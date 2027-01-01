import { Injectable, type OnModuleInit } from '@nestjs/common';
import { JobHandlerRegistry, type Job, type JobHandler, type JobsService } from '@marinoscar/platform-api/jobs';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';

import { CaptureResults } from './capture.results';

/** The job type. Permanent once jobs of this type exist: never rename it. */
export const CAPTURE_IDENTIFY_JOB = 'capture.identify';

const payloadSchema = z.object({ sessionId: z.uuid(), orgId: z.uuid() });

/** Queued in the transaction that creates or retries the capture, so a processing one always has its job. */
export function enqueueIdentify(jobs: JobsService, tx: Prisma.TransactionClient, orgId: string, sessionId: string) {
  return jobs.enqueueWithin(tx, {
    type: CAPTURE_IDENTIFY_JOB,
    reason: 'upload',
    subjectType: 'capture_session',
    subjectId: sessionId,
    payload: { sessionId, orgId },
    orgId,
  });
}

/**
 * Looks at a capture's photos. Server only.
 *
 * Identification is not built yet (#33): until it is, the capture is marked
 * `failed` with `IDENTIFY_NOT_AVAILABLE`, which is what is true. #33 replaces
 * that line with the AI call and hands the result to `CaptureResults`.
 */
@Injectable()
export class CaptureIdentifyHandler implements JobHandler, OnModuleInit {
  readonly type = CAPTURE_IDENTIFY_JOB;
  readonly label = 'Identify what is in a photo';
  readonly profile = { maxRuntimeMs: 5 * 60_000, maxAttempts: 3 };

  constructor(
    private readonly registry: JobHandlerRegistry,
    private readonly results: CaptureResults,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async process(job: Job): Promise<void> {
    const { sessionId, orgId } = payloadSchema.parse(job.payload);
    await this.results.fail(orgId, sessionId, 'IDENTIFY_NOT_AVAILABLE');
  }
}
