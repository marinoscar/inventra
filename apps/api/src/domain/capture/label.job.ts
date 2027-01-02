import { Inject, Injectable, Logger, Optional, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Attributes } from '@app/shared';
import { AI_PRICING, AiService, type AiPricing } from '@marinoscar/platform-api/ai';
import { JobHandlerRegistry, type Job, type JobHandler, type JobsService } from '@marinoscar/platform-api/jobs';
import { Prisma } from '@prisma/client';
import { z } from 'zod';

import { PrismaService } from '../../prisma/prisma.service';
import { CAPTURE_IDENTIFY_FEATURE_ID } from '../../platform/ai/capture-identify.feature';
import { toDate } from '../catalog/catalog.scope';
import { EvidenceService } from '../evidence/evidence.service';
import { askTwice, onAiJobError, recordUsage, usageOf, type AiUsage } from './capture.ai';
import { transition } from './capture.errors';
import { CAPTURE_LABEL_JOB } from './capture.job-types';
import { CaptureMatching } from './capture.matching';
import { newProposalSchema, type NewProposal, type Question } from './capture.schemas';
import { LIMITS, lockSession } from './capture.scope';
import { questionFor, toProposals } from './identify.map';
import { IDENTIFY_INSTRUCTIONS, calledInput, identifyInput } from './identify.prompt';
import { IDENTIFY_SCHEMA_NAME, identifyResultSchema } from './identify.schema';
import { mergeLabel } from './label.map';
import { ItemLookupService } from './lookup.service';
import { isMatchQuestion } from './matcher';
import { OPEN_STATUSES } from './proposal-state';

export { CAPTURE_LABEL_JOB };

const payloadSchema = z.object({
  orgId: z.uuid(),
  sessionId: z.uuid(),
  proposalId: z.uuid(),
  photoId: z.uuid(),
  /** Who sent the photo: the model is asked as them. */
  userId: z.uuid(),
});
type Payload = z.infer<typeof payloadSchema>;

const LABEL_INSTRUCTIONS = `${IDENTIFY_INSTRUCTIONS}

This time it is one more photo of one thing, often a close photo of its label. Answer with exactly that one object.
What the thing is called so far comes before the photo. Keep that name unless this photo shows what it is more exactly.`;

/** Queued in the transaction that marks the proposal `reading`. */
export function enqueueLabel(jobs: JobsService, tx: Prisma.TransactionClient, payload: Payload) {
  return jobs.enqueueWithin(tx, {
    type: CAPTURE_LABEL_JOB,
    reason: 'upload',
    subjectType: 'proposal',
    subjectId: payload.proposalId,
    // A second photo gets its own job, whatever the first one is doing.
    skipDedup: true,
    payload,
    orgId: payload.orgId,
  });
}

/**
 * Reads one label with AI and corrects that proposal. It ends with
 * `labelReading` null, or `failed`; it changes no other proposal. Server only.
 * Nothing read from the label is logged.
 */
@Injectable()
export class CaptureLabelHandler implements JobHandler, OnModuleInit {
  readonly type = CAPTURE_LABEL_JOB;
  readonly label = 'Read a label from a photo';
  readonly profile = { maxRuntimeMs: 5 * 60_000, maxAttempts: 3 };
  private readonly logger = new Logger(CaptureLabelHandler.name);

  constructor(
    private readonly registry: JobHandlerRegistry,
    private readonly prisma: PrismaService,
    private readonly matching: CaptureMatching,
    private readonly evidence: EvidenceService,
    private readonly config: ConfigService,
    /** Absent when the AI slice is not mounted. */
    @Optional() private readonly ai?: AiService,
    @Optional() @Inject(AI_PRICING) private readonly pricing?: AiPricing,
    @Optional() private readonly lookups?: ItemLookupService,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async process(job: Job): Promise<void> {
    const payload = payloadSchema.parse(job.payload);
    const fail = () => this.apply(payload, null);
    try {
      await this.look(job, payload);
    } catch (error) {
      await onAiJobError({
        job,
        sessionId: payload.sessionId,
        error,
        fail,
        config: this.config,
        logger: this.logger,
        maxAttempts: this.profile.maxAttempts,
      });
    }
  }

  private async look(job: Job, payload: Payload): Promise<void> {
    const { orgId, proposalId, photoId, userId } = payload;
    const found = await this.prisma.runInOrg(orgId, async (tx) => {
      // Decided, read already, or another photo was sent since: nothing to ask.
      const waiting = await tx.proposal.findFirst({ where: { id: proposalId, labelPhotoId: photoId, labelReading: 'reading' }, select: { name: true } });
      const photo = waiting && (await tx.capturePhoto.findUnique({ where: { id: photoId }, select: { evidenceId: true } }));
      return photo ? { name: waiting.name, photo } : null;
    });
    if (!found) return;
    const { name, photo } = found;
    const pictures = this.ai ? await this.evidence.forModel(orgId, [photo.evidenceId]) : [];
    if (!this.ai || pictures.length === 0) return this.apply(payload, null);

    const client = this.ai.forUser(userId, { orgId, jobId: job.id, feature: CAPTURE_IDENTIFY_FEATURE_ID });
    const response = await askTwice(() =>
      client.respondStructured({
        schema: identifyResultSchema,
        schemaName: IDENTIFY_SCHEMA_NAME,
        instructions: LABEL_INSTRUCTIONS,
        input: calledInput(identifyInput(pictures.map(({ mimeType, bytes }) => ({ mimeType, base64: bytes.toString('base64') }))), name),
      }),
    );
    const usage = await usageOf(this.pricing, response);
    const [read] = toProposals(response.parsed, [photoId]);
    await this.apply(payload, read ? newProposalSchema.parse(read) : null, usage);
  }

  /** Writes what was read, or `failed`, unless the proposal is no longer waiting for this photo. */
  private async apply({ orgId, sessionId, proposalId, photoId }: Payload, read: NewProposal | null, usage: AiUsage = {}): Promise<void> {
    const lookUp = read && this.lookups ? await this.lookups.automatic(orgId) : false;
    await this.prisma.runInOrg(orgId, async (tx) => {
      // The capture is gone: so is the proposal.
      if (!(await tx.captureSession.count({ where: { id: sessionId } }))) return;
      await lockSession(tx, sessionId);
      await recordUsage(tx, sessionId, usage);
      const row = await tx.proposal.findUnique({ where: { id: proposalId } });
      if (!row || row.labelPhotoId !== photoId || row.labelReading !== 'reading') return;
      const open = (OPEN_STATUSES as readonly string[]).includes(row.status);
      if (!open || !read) {
        await tx.proposal.update({ where: { id: row.id }, data: { labelReading: open ? 'failed' : null } });
        return;
      }
      const values = mergeLabel(
        {
          ...row,
          attributes: row.attributes as Attributes,
          extraDetails: row.extraDetails as Array<{ label: string; value: string }>,
          expiresOn: row.expiresOn?.toISOString().slice(0, 10) ?? null,
        },
        read,
      );
      // What identification still doubts is asked again of the new values. A
      // count question stays: a label does not say how many there are.
      const asked = row.question as Question | null;
      let question = asked;
      let status = row.status;
      if (asked && (asked.kind ?? 'choice') === 'choice' && !isMatchQuestion(asked) && !asked.options.some((option) => option.values.quantity !== undefined)) {
        question = questionFor({
          name: values.name,
          categoryId: values.categoryId,
          quantity: row.quantity.toNumber(),
          countIsCertain: row.countIsCertain,
          confidence: row.editedFields.includes('name') ? 1 : (values.confidence ?? 1),
        });
        if (!question) status = transition(row, 'withdraw');
      }
      // What the photo gave says so; what identification read elsewhere keeps its photo.
      const given = new Map((row.sources as Array<{ field: string; photoId: string }>).map((source) => [source.field, source.photoId]));
      const plain = ['name', 'brand', 'model', 'expiresOn'] as const;
      const before = { name: row.name, brand: row.brand, model: row.model, expiresOn: row.expiresOn?.toISOString().slice(0, 10) ?? null };
      const printed = new Set((read.sources ?? []).map((source) => source.field));
      for (const field of plain) {
        // The same value seen again was not learnt here, unless this photo has it printed.
        if (!row.editedFields.includes(field) && read[field] && (printed.has(field) || read[field] !== before[field])) given.set(field, photoId);
      }
      for (const key of Object.keys((read.attributes ?? {}) as Attributes)) {
        if (!row.editedFields.includes(`attributes.${key}`) && key in values.attributes) given.set(`attr:${key}`, photoId);
      }
      if (!row.editedFields.includes('extraDetails')) {
        for (const { label } of read.extraDetails ?? []) given.set(`extra:${label}`, photoId);
      }
      await tx.proposal.update({
        where: { id: row.id },
        data: {
          sources: [...given].map(([field, from]) => ({ field, photoId: from })),
          ...values,
          expiresOn: toDate(values.expiresOn),
          question: question ?? Prisma.DbNull,
          status,
          labelReading: null,
        },
      });
      await this.matching.run(tx, { id: row.id });
      // The label may have named the brand and model.
      if (lookUp) await this.lookups!.forProposals(tx, orgId, sessionId, { ids: [row.id] });
    }, LIMITS);
  }
}
