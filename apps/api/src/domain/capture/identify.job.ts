import { Inject, Injectable, Logger, Optional, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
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
import { CaptureResults, type PendingCapture } from './capture.results';
import { focusByPhoto, toProposals } from './identify.map';
import { identifyInput, identifyInstructions } from './identify.prompt';
import { IDENTIFY_SCHEMA_NAME, identifyResultSchema, type IdentifyResult } from './identify.schema';
import { CapturePhotoReread } from './photo-reread';

export { CAPTURE_IDENTIFY_JOB };

/** A screen that asked for the capture this recently is still open: nobody is notified. */
export const STILL_WATCHING_MS = 15_000;

const payloadSchema = z.object({
  sessionId: z.uuid(),
  orgId: z.uuid(),
  /** Set: one item is read again after its photos changed (`photo-reread.ts`). */
  proposalId: z.uuid().optional(),
  userId: z.uuid().optional(),
});

/** Queued in the transaction that creates or retries the capture, so a processing one always has its job. */
export function enqueueIdentify(jobs: JobsService, tx: Prisma.TransactionClient, orgId: string, sessionId: string) {
  return jobs.enqueueWithin(tx, {
    type: CAPTURE_IDENTIFY_JOB,
    reason: 'upload',
    subjectType: 'capture_session',
    subjectId: sessionId,
    // A retry must get its own job, even while the one that failed is still finishing.
    skipDedup: true,
    payload: { sessionId, orgId },
    orgId,
  });
}

/**
 * Looks at a capture's photos with AI, as the person who started it. Server only.
 * A job that names a proposal reads that item's photos again instead.
 *
 * The capture ends `ready` (perhaps with nothing found) or `failed` with a code:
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
    const { sessionId, orgId, proposalId, userId } = payloadSchema.parse(job.payload);
    if (proposalId && userId) return this.reread!.run(job, { orgId, sessionId, proposalId, userId }, this.profile.maxAttempts);
    try {
      // Already finished (a job that ran before): the model is not asked again.
      const capture = await this.results.pending(orgId, sessionId);
      if (!capture) return;
      await this.identify(job, orgId, sessionId, capture);
    } catch (error) {
      const fail = (code: string) => this.results.fail(orgId, sessionId, code);
      await onAiJobError({ job, sessionId, error, fail, config: this.config, logger: this.logger, maxAttempts: this.profile.maxAttempts });
    }
  }

  private async identify(job: Job, orgId: string, sessionId: string, capture: PendingCapture): Promise<void> {
    const fail = async (code: string) => {
      await this.results.fail(orgId, sessionId, code);
    };
    const { userId } = capture;
    if (!this.ai) return fail('AI_DISABLED');
    // The person who started it no longer has an account: nobody to run it as.
    if (!userId) return fail('IDENTIFY_FAILED');

    const pictures = await this.evidence.forModel(orgId, capture.photos.map((photo) => photo.evidenceId));
    if (pictures.length === 0) return fail('PHOTO_UNREADABLE');
    const photoIds = pictures.map((picture) => capture.photos.find((photo) => photo.evidenceId === picture.evidenceId)!.id);

    const client = this.ai.forUser(userId, { orgId, jobId: job.id, feature: CAPTURE_IDENTIFY_FEATURE_ID });
    const ask = () =>
      client.respondStructured({
        schema: identifyResultSchema,
        schemaName: IDENTIFY_SCHEMA_NAME,
        instructions: identifyInstructions(capture.subject),
        input: identifyInput(pictures.map(({ mimeType, bytes }) => ({ mimeType, base64: bytes.toString('base64') }))),
      });
    const response = await askTwice(ask);

    const parsed: IdentifyResult = response.parsed;
    const numbers = photoIds.map((id) => capture.photos.find((photo) => photo.id === id)!.position);
    const proposals = toProposals(parsed, photoIds, { subject: capture.subject, numbers });
    const usage = await usageOf(this.pricing, response);
    const suggested = parsed.showsPlace ? 'place' : 'items';
    if (!(await this.results.ready(orgId, sessionId, proposals, usage, suggested))) return;
    this.logger.log(`job ${job.id}: ${proposals.length} proposal(s) for capture ${sessionId}`);

    // The capture is saved: nothing below may turn it into a failure.
    try {
      const evidenceOf = new Map(capture.photos.map((photo) => [photo.id, photo.evidenceId]));
      for (const [photoId, region] of focusByPhoto(proposals)) {
        await this.evidence.frameByAi(orgId, evidenceOf.get(photoId)!, region);
      }
      await this.notifyIfGone(orgId, sessionId, userId, proposals.length);
    } catch (error) {
      this.logger.warn(`job ${job.id}: framing or notifying failed (${error instanceof Error ? error.name : 'unknown'})`);
    }
  }

  /** After the commit. Only when the screen that showed the capture was left. */
  private async notifyIfGone(orgId: string, sessionId: string, userId: string, count: number): Promise<void> {
    if (!this.notifications) return;
    const watchedAt = await this.results.watchedAt(orgId, sessionId);
    if (watchedAt && Date.now() - watchedAt.getTime() < STILL_WATCHING_MS) return;
    await this.notifications.notifyNow(CAPTURE_READY_EVENT, userId, {
      count,
      captureId: sessionId,
    });
  }
}
