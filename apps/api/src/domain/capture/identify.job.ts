import { Inject, Injectable, Logger, Optional, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MAX_MODEL_PHOTOS } from '@app/shared';
import { AI_PRICING, AiService, type AiPricing } from '@marinoscar/platform-api/ai';
import { JobHandlerRegistry, type Job, type JobHandler, type JobsService } from '@marinoscar/platform-api/jobs';
import { NotificationsService } from '@marinoscar/platform-api/notifications';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';

import { CAPTURE_IDENTIFY_FEATURE_ID } from '../../platform/ai/capture-identify.feature';
import { CAPTURE_READY_EVENT } from '../../platform/notifications/capture-ready.notification';
import { EvidenceService } from '../evidence/evidence.service';
import { CAPTURE_IDENTIFY_JOB } from './capture.job-types';
import { askTwice, onAiJobError, usageOf } from './capture.ai';
import { CaptureResults, type PendingGroup } from './capture.results';
import type { Settled } from './capture.scope';
import { focusByPhoto, toProposals, withRest } from './identify.map';
import { identifyInput, identifyInstructions } from './identify.prompt';
import { IDENTIFY_SCHEMA_NAME, identifyResultSchema, type IdentifyResult } from './identify.schema';
import { CapturePhotoReread } from './photo-reread';

export { CAPTURE_IDENTIFY_JOB };

/** A screen that asked for the capture this recently is still open: nobody is notified. */
export const STILL_WATCHING_MS = 15_000;

const payloadSchema = z.object({
  sessionId: z.uuid(),
  orgId: z.uuid(),
  /** The group of photos to read; left out by a job queued before groups. */
  groupId: z.uuid().optional(),
  /** Set: one item is read again after its photos changed (`photo-reread.ts`). */
  proposalId: z.uuid().optional(),
  userId: z.uuid().optional(),
});

/** Queued in the transaction that makes the group `waiting`, so a waiting one always has its job. */
export function enqueueIdentify(jobs: JobsService, tx: Prisma.TransactionClient, orgId: string, sessionId: string, groupId: string) {
  return jobs.enqueueWithin(tx, {
    type: CAPTURE_IDENTIFY_JOB,
    reason: 'upload',
    subjectType: 'capture_group',
    subjectId: groupId,
    // A retry must get its own job, even while the one that failed is still finishing.
    skipDedup: true,
    payload: { sessionId, orgId, groupId },
    orgId,
  });
}

/**
 * Looks at one group of a capture's photos with AI, as the person who started
 * it. Server only. A job that names a proposal reads that item's photos again
 * instead.
 *
 * The group ends `done` (perhaps with nothing found) or `failed` with a code:
 * an AI error code (`AI_DISABLED`, `AI_KEY_REQUIRED`, `AI_RATE_LIMITED`, ...),
 * `UNREADABLE_RESULT`, `PHOTO_UNREADABLE` or `IDENTIFY_FAILED`. Only counts and
 * codes are logged: never a name, a label or the answer.
 */
@Injectable()
export class CaptureIdentifyHandler implements JobHandler, OnModuleInit {
  readonly type = CAPTURE_IDENTIFY_JOB;
  readonly label = 'Identify what is in a photo';
  readonly profile = { maxRuntimeMs: 5 * 60_000, maxAttempts: 3 };
  private readonly logger = new Logger(CaptureIdentifyHandler.name);

  constructor(
    private readonly registry: JobHandlerRegistry,
    private readonly results: CaptureResults,
    private readonly evidence: EvidenceService,
    private readonly config: ConfigService,
    /** Absent when the AI slice is not mounted. */
    @Optional() private readonly ai?: AiService,
    @Optional() private readonly notifications?: NotificationsService,
    /** Bound only by an app that has a price list. */
    @Optional() @Inject(AI_PRICING) private readonly pricing?: AiPricing,
    @Optional() private readonly reread?: CapturePhotoReread,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async process(job: Job): Promise<void> {
    const { sessionId, orgId, groupId, proposalId, userId } = payloadSchema.parse(job.payload);
    if (proposalId && userId) return this.reread!.run(job, { orgId, sessionId, proposalId, userId }, this.profile.maxAttempts);
    const fail = (code: string) => this.fail(job, orgId, sessionId, code, groupId);
    try {
      // Read already (a job that ran before): the model is not asked again.
      const group = await this.results.claim(orgId, sessionId, groupId);
      if (!group) return;
      await this.identify(job, orgId, sessionId, group);
    } catch (error) {
      await onAiJobError({ job, sessionId, error, fail, config: this.config, logger: this.logger, maxAttempts: this.profile.maxAttempts });
    }
  }

  private async fail(job: Job, orgId: string, sessionId: string, code: string, groupId?: string): Promise<void> {
    await this.announce(job, orgId, sessionId, await this.results.failGroup(orgId, sessionId, code, groupId));
  }

  private async identify(job: Job, orgId: string, sessionId: string, group: PendingGroup): Promise<void> {
    const fail = (code: string) => this.fail(job, orgId, sessionId, code, group.id);
    const { userId } = group;
    if (!this.ai) return fail('AI_DISABLED');
    // The person who started it no longer has an account: nobody to run it as.
    if (!userId) return fail('IDENTIFY_FAILED');
    // Every photo of it was deleted since: there is nothing to read.
    if (group.photos.length === 0) {
      return this.announce(job, orgId, sessionId, await this.results.ready(orgId, sessionId, [], {}, null, group.id));
    }

    const sent = group.photos.slice(0, MAX_MODEL_PHOTOS);
    const pictures = await this.evidence.forModel(orgId, sent.map((photo) => photo.evidenceId));
    if (pictures.length === 0) return fail('PHOTO_UNREADABLE');
    const photos = pictures.map((picture) => sent.find((photo) => photo.evidenceId === picture.evidenceId)!);
    const photoIds = photos.map((photo) => photo.id);

    const client = this.ai.forUser(userId, { orgId, jobId: job.id, feature: CAPTURE_IDENTIFY_FEATURE_ID });
    const ask = () =>
      client.respondStructured({
        schema: identifyResultSchema,
        schemaName: IDENTIFY_SCHEMA_NAME,
        instructions: identifyInstructions(group.subject),
        input: identifyInput(pictures.map(({ mimeType, bytes }) => ({ mimeType, base64: bytes.toString('base64') }))),
      });
    const response = await askTwice(ask);

    const parsed: IdentifyResult = response.parsed;
    const read = toProposals(parsed, photoIds, { subject: group.subject, numbers: photos.map((photo) => photo.position) });
    const proposals =
      group.subject === 'one' ? withRest(read, group.photos.slice(MAX_MODEL_PHOTOS).map((photo) => photo.id)) : read;
    const usage = await usageOf(this.pricing, response);
    const suggested = parsed.showsPlace ? 'place' : 'items';
    const settled = await this.results.ready(orgId, sessionId, proposals, usage, suggested, group.id);
    if (!settled) return;
    this.logger.log(`job ${job.id}: ${proposals.length} proposal(s) for capture ${sessionId}`);

    // The group is saved: nothing below may turn it into a failure.
    try {
      const evidenceOf = new Map(group.photos.map((photo) => [photo.id, photo.evidenceId]));
      for (const [photoId, region] of focusByPhoto(proposals)) {
        await this.evidence.frameByAi(orgId, evidenceOf.get(photoId)!, region);
      }
    } catch (error) {
      this.logger.warn(`job ${job.id}: framing failed (${error instanceof Error ? error.name : 'unknown'})`);
    }
    await this.announce(job, orgId, sessionId, settled);
  }

  /**
   * After the commit, and only by the job that ended the looking: one
   * notification for a whole capture, when the screen that showed it was left.
   */
  private async announce(job: Job, orgId: string, sessionId: string, settled: Settled | null): Promise<void> {
    if (!settled?.ended || settled.status !== 'ready' || !settled.userId || !this.notifications) return;
    try {
      const watchedAt = await this.results.watchedAt(orgId, sessionId);
      if (watchedAt && Date.now() - watchedAt.getTime() < STILL_WATCHING_MS) return;
      await this.notifications.notifyNow(CAPTURE_READY_EVENT, settled.userId, { count: settled.found, captureId: sessionId });
    } catch (error) {
      this.logger.warn(`job ${job.id}: notifying failed (${error instanceof Error ? error.name : 'unknown'})`);
    }
  }
}
