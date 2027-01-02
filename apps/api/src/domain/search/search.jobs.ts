import { Injectable, type OnModuleInit } from '@nestjs/common';
import { JobHandlerRegistry, type Job, type JobHandler } from '@marinoscar/platform-api/jobs';
import { z } from 'zod';

import { PrismaService } from '../../prisma/prisma.service';
import { SearchIndex } from './search-index';

/** Permanent once jobs of a type exist: never rename one. */
export const SEARCH_REINDEX_JOB = 'search.reindex';
export const SEARCH_REBUILD_JOB = 'search.rebuild';

const BATCH = 500;
const payloadSchema = z.object({ orgId: z.uuid() });

async function drain(prisma: PrismaService, index: SearchIndex, orgId: string): Promise<void> {
  // A transaction per batch: a large household never holds one for long.
  while ((await prisma.runInOrg(orgId, (tx) => index.refresh(tx, orgId, BATCH), { timeout: 60_000 })) === BATCH);
}

/** Writes what is left when more entries are stale than a search writes itself. */
@Injectable()
export class SearchReindexHandler implements JobHandler, OnModuleInit {
  readonly type = SEARCH_REINDEX_JOB;
  readonly label = 'Update the search index';
  readonly profile = { maxRuntimeMs: 10 * 60_000, maxAttempts: 3 };

  constructor(
    private readonly registry: JobHandlerRegistry,
    private readonly prisma: PrismaService,
    private readonly index: SearchIndex,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async process(job: Job): Promise<void> {
    await drain(this.prisma, this.index, payloadSchema.parse(job.payload).orgId);
  }
}

/** Makes a household's index again from nothing but its sources. */
@Injectable()
export class SearchRebuildHandler implements JobHandler, OnModuleInit {
  readonly type = SEARCH_REBUILD_JOB;
  readonly label = 'Rebuild the search index';
  readonly profile = { maxRuntimeMs: 10 * 60_000, maxAttempts: 3 };

  constructor(
    private readonly registry: JobHandlerRegistry,
    private readonly prisma: PrismaService,
    private readonly index: SearchIndex,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async process(job: Job): Promise<void> {
    const { orgId } = payloadSchema.parse(job.payload);
    await this.prisma.runInOrg(orgId, (tx) => this.index.invalidate(tx, orgId), { timeout: 60_000 });
    await drain(this.prisma, this.index, orgId);
  }
}
