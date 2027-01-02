import { Inject, Injectable, Logger, Optional, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AI_PRICING, AiService, type AiPricing } from '@marinoscar/platform-api/ai';
import { JobHandlerRegistry, type Job, type JobHandler, type JobsService } from '@marinoscar/platform-api/jobs';
import { NotificationsService } from '@marinoscar/platform-api/notifications';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';

import { CAPTURE_PLACE_FEATURE_ID } from '../../platform/ai/capture-place.feature';
import { CAPTURE_READY_EVENT } from '../../platform/notifications/capture-ready.notification';
import { EvidenceService } from '../evidence/evidence.service';
import { CAPTURE_PLACE_JOB } from './capture.job-types';
import { askTwice, onAiJobError, usageOf } from './capture.ai';
import { CaptureResults, type PendingCapture } from './capture.results';
import type { CapturePurpose } from './capture.schemas';
import { STILL_WATCHING_MS, enqueueIdentify } from './identify.job';
import { toPlaceResult } from './place.map';
import { PLACE_INSTRUCTIONS, placeInput } from './place.prompt';
import { PLACE_SCHEMA_NAME, placeAnswerSchema } from './place.schema';

export { CAPTURE_PLACE_JOB };

const payloadSchema = z.object({ sessionId: z.uuid(), orgId: z.uuid() });

/** Queues the job that looks at a capture's photos for what they are for, in the caller's transaction. */
export function enqueueLook(jobs: JobsService, tx: Prisma.TransactionClient, orgId: string, sessionId: string, purpose: CapturePurpose) {
  if (purpose === 'items') return enqueueIdentify(jobs, tx, orgId, sessionId);
  return jobs.enqueueWithin(tx, {
    type: CAPTURE_PLACE_JOB,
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
 * Reads a room or a piece of storage from a capture's photos with AI, as the
 * person who started it. Server only; it saves a suggestion and creates nothing.
 * The capture ends `ready` (with or without a place seen) or `failed` with a
 * code, as `capture.identify` does.
 */
@Injectable()
export class CapturePlaceHandler implements JobHandler, OnModuleInit {
  readonly type = CAPTURE_PLACE_JOB;
  readonly label = 'Read a place from a photo';
  readonly profile = { maxRuntimeMs: 5 * 60_000, maxAttempts: 3 };
  private readonly logger = new Logger(CapturePlaceHandler.name);

  constructor(
    private readonly registry: JobHandlerRegistry,
    private readonly results: CaptureResults,
    private readonly evidence: EvidenceService,
    private readonly config: ConfigService,
    /** Absent when the AI slice is not mounted. */
    @Optional() private readonly ai?: AiService,
    @Optional() private readonly notifications?: NotificationsService,
    @Optional() @Inject(AI_PRICING) private readonly pricing?: AiPricing,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async process(job: Job): Promise<void> {
    const { sessionId, orgId } = payloadSchema.parse(job.payload);
    const fail = (code: string) => this.results.fail(orgId, sessionId, code);
    try {
      const capture = await this.results.pending(orgId, sessionId);
      if (!capture) return;
      await this.look(job, orgId, sessionId, capture);
    } catch (error) {
      await onAiJobError({ job, sessionId, error, fail, config: this.config, logger: this.logger, maxAttempts: this.profile.maxAttempts });
    }
  }

  private async look(job: Job, orgId: string, sessionId: string, capture: PendingCapture): Promise<void> {
    const fail = async (code: string) => {
      await this.results.fail(orgId, sessionId, code);
    };
    const { userId } = capture;
    if (!this.ai) return fail('AI_DISABLED');
    if (!userId) return fail('IDENTIFY_FAILED');

    const pictures = await this.evidence.forModel(orgId, capture.photos.map((photo) => photo.evidenceId));
    if (pictures.length === 0) return fail('PHOTO_UNREADABLE');

    const client = this.ai.forUser(userId, { orgId, jobId: job.id, feature: CAPTURE_PLACE_FEATURE_ID });
    const response = await askTwice(() =>
      client.respondStructured({
        schema: placeAnswerSchema,
        schemaName: PLACE_SCHEMA_NAME,
        instructions: PLACE_INSTRUCTIONS,
        input: placeInput(pictures.map(({ mimeType, bytes }) => ({ mimeType, base64: bytes.toString('base64') }))),
      }),
    );

    const found = toPlaceResult(response.parsed);
    if (!(await this.results.place(orgId, sessionId, found, await usageOf(this.pricing, response)))) return;
    this.logger.log(`job ${job.id}: ${found?.storageSpots.length ?? 0} spot(s) for capture ${sessionId}`);

    // The capture is saved: nothing below may turn it into a failure.
    try {
      const watchedAt = await this.results.watchedAt(orgId, sessionId);
      if (watchedAt && Date.now() - watchedAt.getTime() < STILL_WATCHING_MS) return;
      await this.notifications?.notifyNow(CAPTURE_READY_EVENT, userId, { count: found ? 1 : 0, captureId: sessionId, purpose: 'place' });
    } catch (error) {
      this.logger.warn(`job ${job.id}: notifying failed (${error instanceof Error ? error.name : 'unknown'})`);
    }
  }
}
