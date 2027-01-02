import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MAX_MODEL_PHOTOS, type Attributes } from '@app/shared';
import { AI_PRICING, AiService, type AiPricing } from '@marinoscar/platform-api/ai';
import type { Job, JobsService } from '@marinoscar/platform-api/jobs';
import { Prisma } from '@prisma/client';

import { PrismaService } from '../../prisma/prisma.service';
import { CAPTURE_IDENTIFY_FEATURE_ID } from '../../platform/ai/capture-identify.feature';
import { toDate } from '../catalog/catalog.scope';
import { EvidenceService } from '../evidence/evidence.service';
import { askTwice, onAiJobError, recordUsage, usageOf, type AiUsage } from './capture.ai';
import { CAPTURE_IDENTIFY_JOB } from './capture.job-types';
import { CaptureMatching } from './capture.matching';
import { CaptureRecovery } from './capture.recovery';
import { newProposalSchema, type NewProposal, type Question } from './capture.schemas';
import { LIMITS, lockSession } from './capture.scope';
import { questionFor, toProposals } from './identify.map';
import { calledInput, identifyInput, identifyInstructions } from './identify.prompt';
import { IDENTIFY_SCHEMA_NAME, identifyResultSchema } from './identify.schema';
import { mergeReread } from './label.map';
import { isMatchQuestion } from './matcher';
import { OPEN_STATUSES } from './proposal-state';

export type RereadPayload = {
  orgId: string;
  sessionId: string;
  proposalId: string;
  /** Who moved the photos: the model is asked as them. */
  userId: string;
};

/** Queued in the transaction that marks the proposal `reading`. The same job type as identification. */
export function enqueueReread(jobs: JobsService, tx: Prisma.TransactionClient, payload: RereadPayload) {
  return jobs.enqueueWithin(tx, {
    type: CAPTURE_IDENTIFY_JOB,
    reason: 'upload',
    subjectType: 'proposal',
    subjectId: payload.proposalId,
    // Photos moved again get their own job, whatever the one before is doing.
    skipDedup: true,
    payload,
    orgId: payload.orgId,
  });
}

/** The name goes in the message, not here: it is data, perhaps read from a photo. */
const SHARED_NOTE = 'Some of these photos also show other things. Describe and count only the one thing named before the first photo.';

/**
 * Reads one item again after its photos changed: its photos only, as one thing.
 * A value a person changed is never replaced. It ends with `photoReading` null,
 * or `failed`. Nothing read is logged.
 */
@Injectable()
export class CapturePhotoReread {
  private readonly logger = new Logger(CapturePhotoReread.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly matching: CaptureMatching,
    private readonly recovery: CaptureRecovery,
    private readonly evidence: EvidenceService,
    private readonly config: ConfigService,
    /** Absent when the AI slice is not mounted. */
    @Optional() private readonly ai?: AiService,
    @Optional() @Inject(AI_PRICING) private readonly pricing?: AiPricing,
  ) {}

  async run(job: Job, payload: RereadPayload, maxAttempts: number): Promise<void> {
    const fail = () => this.fail(job, payload);
    try {
      await this.look(job, payload);
    } catch (error) {
      await onAiJobError({ job, sessionId: payload.sessionId, error, fail, config: this.config, logger: this.logger, maxAttempts });
    }
  }

  private async look(job: Job, payload: RereadPayload): Promise<void> {
    const { orgId, proposalId, userId } = payload;
    const found = await this.prisma.runInOrg(orgId, async (tx) => {
      const row = await tx.proposal.findFirst({
        where: { id: proposalId, photoReading: 'reading', status: { in: [...OPEN_STATUSES] } },
        select: { name: true, photos: { select: { photoId: true, photo: { select: { evidenceId: true } } }, orderBy: { position: 'asc' } } },
      });
      if (!row) return null;
      // A photo that also shows something else, such as a shelf.
      const shared = await tx.proposalPhoto.count({
        where: { photoId: { in: row.photos.map((each) => each.photoId) }, proposalId: { not: proposalId } },
      });
      return { ...row, shared: shared > 0 };
    });
    if (!found) return;
    const sent = found.photos.slice(0, MAX_MODEL_PHOTOS);
    const pictures = this.ai ? await this.evidence.forModel(orgId, sent.map((each) => each.photo.evidenceId)) : [];
    if (!this.ai || pictures.length === 0) return this.fail(job, payload);
    const photoIds = pictures.map((picture) => found.photos.find((each) => each.photo.evidenceId === picture.evidenceId)!.photoId);

    const client = this.ai.forUser(userId, { orgId, jobId: job.id, feature: CAPTURE_IDENTIFY_FEATURE_ID });
    const instructions = found.shared ? `${identifyInstructions('one')}\n\n${SHARED_NOTE}` : identifyInstructions('one');
    const input = identifyInput(pictures.map(({ mimeType, bytes }) => ({ mimeType, base64: bytes.toString('base64') })));
    const response = await askTwice(() =>
      client.respondStructured({
        schema: identifyResultSchema,
        schemaName: IDENTIFY_SCHEMA_NAME,
        instructions,
        input: found.shared ? calledInput(input, found.name) : input,
      }),
    );
    const usage = await usageOf(this.pricing, response);
    const [read] = toProposals(response.parsed, photoIds, { subject: 'one' });
    // Nothing in the answer, but it was paid for.
    if (!read) return this.fail(job, payload, usage);
    await this.apply(payload, found.photos.map((each) => each.photoId), newProposalSchema.parse(read), usage);
  }

  /** `failed`, unless another job for this item is coming. */
  private async fail(job: Job, { orgId, sessionId, proposalId }: RereadPayload, usage: AiUsage = {}): Promise<void> {
    await this.prisma.runInOrg(orgId, async (tx) => {
      // The capture is gone: so is the proposal.
      if (!(await tx.captureSession.count({ where: { id: sessionId } }))) return;
      await lockSession(tx, sessionId);
      await recordUsage(tx, sessionId, usage);
      await this.recovery.failAbandonedPhotoReading(tx, proposalId, job.id);
    }, LIMITS);
  }

  private async apply(
    { orgId, sessionId, proposalId }: RereadPayload,
    sent: readonly string[],
    read: NewProposal,
    usage: AiUsage,
  ): Promise<void> {
    await this.prisma.runInOrg(orgId, async (tx) => {
      if (!(await tx.captureSession.count({ where: { id: sessionId } }))) return;
      await lockSession(tx, sessionId);
      await recordUsage(tx, sessionId, usage);
      const row = await tx.proposal.findUnique({ where: { id: proposalId }, include: { photos: true } });
      if (!row || row.photoReading !== 'reading') return;
      // Moved again since: the job queued for that reads them.
      const now = row.photos.map((each) => each.photoId).sort();
      if (now.join() !== [...sent].sort().join()) return;
      if (!(OPEN_STATUSES as readonly string[]).includes(row.status)) {
        await tx.proposal.update({ where: { id: row.id }, data: { photoReading: null } });
        return;
      }
      const values = mergeReread(
        {
          ...row,
          attributes: row.attributes as Attributes,
          extraDetails: row.extraDetails as Array<{ label: string; value: string }>,
          expiresOn: row.expiresOn?.toISOString().slice(0, 10) ?? null,
          quantity: row.quantity.toNumber(),
        },
        read,
      );
      // A question about the photos, or which product, stands; a doubt about the
      // values is asked again of the new ones.
      const asked = row.question as Question | null;
      const keep = asked !== null && ((asked.kind ?? 'choice') !== 'choice' || isMatchQuestion(asked));
      const question = keep
        ? asked
        : questionFor({
            name: values.name,
            categoryId: values.categoryId,
            quantity: values.quantity,
            countIsCertain: values.countIsCertain,
            confidence: row.editedFields.includes('name') ? 1 : (values.confidence ?? 1),
          });
      const main = (read.photos ?? []).find((photo) => photo.photoId === read.photoId);
      await tx.proposal.update({
        where: { id: row.id },
        data: {
          ...values,
          expiresOn: toDate(values.expiresOn),
          sources: read.sources ?? [],
          question: question ?? Prisma.DbNull,
          status: question ? 'needs_answer' : 'ready',
          photoReading: null,
          ...(main ? { photoId: main.photoId, box: main.box ?? Prisma.DbNull } : {}),
        },
      });
      for (const { photoId, box } of read.photos ?? []) {
        await tx.proposalPhoto.updateMany({ where: { proposalId: row.id, photoId }, data: { box: box ?? Prisma.DbNull } });
      }
      await this.matching.run(tx, { id: row.id });
    }, LIMITS);
  }
}
