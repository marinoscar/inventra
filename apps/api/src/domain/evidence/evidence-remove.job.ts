import { Injectable, type OnModuleInit } from '@nestjs/common';
import { JobHandlerRegistry, type Job, type JobHandler } from '@marinoscar/platform-api/jobs';
import { z } from 'zod';

import { EVIDENCE_OBJECT_REMOVE_JOB, EvidenceFiles } from './evidence.files';

const payloadSchema = z.object({ objectId: z.uuid(), orgId: z.uuid(), userId: z.uuid() });

/**
 * Retries the removal of a file that no evidence uses, after the store refused
 * it the first time. Server only.
 */
@Injectable()
export class EvidenceObjectRemoveHandler implements JobHandler, OnModuleInit {
  readonly type = EVIDENCE_OBJECT_REMOVE_JOB;
  readonly label = 'Remove a deleted file';
  readonly profile = { maxRuntimeMs: 5 * 60_000, maxAttempts: 10 };

  constructor(
    private readonly registry: JobHandlerRegistry,
    private readonly files: EvidenceFiles,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async process(job: Job): Promise<void> {
    await this.files.removeNow(payloadSchema.parse(job.payload));
  }
}
