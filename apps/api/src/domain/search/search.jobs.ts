import { Injectable, Optional, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AiError } from '@marinoscar/platform-api/ai';
import { JobHandlerRegistry, JobsService, type Job, type JobHandler } from '@marinoscar/platform-api/jobs';
import { z } from 'zod';

import { PrismaService } from '../../prisma/prisma.service';
import { EvidenceService } from '../evidence/evidence.service';
import { SearchAi } from './search-ai.service';
import { SearchIndex } from './search-index';
import { SEARCH_EMBED_JOB, SEARCH_PHOTO_DISCARD_JOB, SEARCH_REBUILD_JOB, SEARCH_REINDEX_JOB } from './search.job-types';
import { SearchVectors } from './search-vectors';

export { SEARCH_REBUILD_JOB, SEARCH_REINDEX_JOB };

const BATCH = 500;
const payloadSchema = z.object({ orgId: z.uuid(), userId: z.uuid().optional() });
const embedSchema = z.object({ orgId: z.uuid(), userId: z.uuid() });
const discardSchema = z.object({ objectId: z.uuid(), orgId: z.uuid(), userId: z.uuid() });

/** One job per household at a time: it goes on until nothing waits. */
export function enqueueEmbed(jobs: JobsService, orgId: string, userId: string) {
  return jobs.enqueue({ type: SEARCH_EMBED_JOB, reason: 'rerun', subjectType: 'search_vectors', subjectId: orgId, payload: { orgId, userId }, orgId });
}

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
    private readonly jobs: JobsService,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async process(job: Job): Promise<void> {
    const { orgId, userId } = payloadSchema.parse(job.payload);
    await drain(this.prisma, this.index, orgId);
    if (userId) await enqueueEmbed(this.jobs, orgId, userId);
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
    private readonly jobs: JobsService,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async process(job: Job): Promise<void> {
    const { orgId, userId } = payloadSchema.parse(job.payload);
    await this.prisma.runInOrg(orgId, (tx) => this.index.invalidate(tx, orgId), { timeout: 60_000 });
    await drain(this.prisma, this.index, orgId);
    if (userId) await enqueueEmbed(this.jobs, orgId, userId);
  }
}

/**
 * Gives every written entry its vectors, 50 entries a call, as the person whose
 * search or rebuild asked for it. Only texts that changed are embedded. Server
 * only. With AI off or no key it ends: the next search by meaning asks again.
 */
@Injectable()
export class SearchEmbedHandler implements JobHandler, OnModuleInit {
  readonly type = SEARCH_EMBED_JOB;
  readonly label = 'Update search by meaning';
  readonly profile = { maxRuntimeMs: 10 * 60_000, maxAttempts: 3 };

  constructor(
    private readonly registry: JobHandlerRegistry,
    private readonly prisma: PrismaService,
    private readonly vectors: SearchVectors,
    private readonly ai: SearchAi,
    private readonly config: ConfigService,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async process(job: Job): Promise<void> {
    const { orgId, userId } = embedSchema.parse(job.payload);
    const run = <R>(work: Parameters<typeof this.prisma.runInOrg<R>>[1]) => this.prisma.runInOrg(orgId, work, { timeout: 60_000 });
    try {
      for (;;) {
        const { batch, held } = await run(async (tx) => {
          const waiting = await this.vectors.waiting(tx, orgId);
          return { batch: waiting, held: await this.vectors.known(tx, orgId, waiting) };
        });
        if (batch.length === 0) break;
        const missing = new Map(batch.flatMap((entry) => entry.parts).filter((part) => !held.has(part.hash)).map((part) => [part.hash, part.text]));
        if (missing.size > 0) {
          // The model is asked outside any transaction.
          const made = await this.ai.embed(userId, orgId, [...missing.values()], undefined, job.id);
          [...missing.keys()].forEach((hash, at) => held.set(hash, made[at]!));
        }
        await run((tx) => this.vectors.store(tx, orgId, batch, held));
      }
      await run((tx) => this.vectors.dropOld(tx, orgId));
    } catch (error) {
      if (!AiError.isAiError(error)) throw error;
      const limit = error.code === 'AI_RATE_LIMITED' && (error.getResponse().details as { window?: string } | undefined)?.window !== 'day';
      if (limit && job.rateLimitHits < this.config.get<number>('jobs.rateLimitMaxHits', 10)) throw error.toRateLimitError() ?? error;
      if (error.code === 'AI_PROVIDER_UNAVAILABLE') throw error;
    }
  }
}

/** Removes the photo of a search by picture, unless it was kept to add the item from. */
@Injectable()
export class SearchPhotoDiscardHandler implements JobHandler, OnModuleInit {
  readonly type = SEARCH_PHOTO_DISCARD_JOB;
  readonly label = 'Remove a search photo';
  readonly profile = { maxRuntimeMs: 60_000, maxAttempts: 3 };

  constructor(
    private readonly registry: JobHandlerRegistry,
    @Optional() private readonly evidence?: EvidenceService,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async process(job: Job): Promise<void> {
    await this.evidence?.discardUpload(discardSchema.parse(job.payload));
  }
}
