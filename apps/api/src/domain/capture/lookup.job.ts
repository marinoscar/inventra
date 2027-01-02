import { Inject, Injectable, Logger, Optional, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AI_PRICING, AiError, AiService, type AiPricing } from '@marinoscar/platform-api/ai';
import { JobHandlerRegistry, type Job, type JobHandler } from '@marinoscar/platform-api/jobs';
import { Prisma } from '@prisma/client';
import { z } from 'zod';

import { PrismaService } from '../../prisma/prisma.service';
import { ITEM_LOOKUP_FEATURE_ID } from '../../platform/ai/item-lookup.feature';
import { askTwice, usageOf, type AiUsage } from './capture.ai';
import { CAPTURE_LOOKUP_JOB } from './capture.job-types';
import {
  SEARCH_INSTRUCTIONS,
  STRUCTURE_INSTRUCTIONS,
  lookupInputSchema,
  numbered,
  readResult,
  structureSchema,
  type LookupResult,
} from './lookup.map';

const payloadSchema = z.object({ orgId: z.uuid(), lookupId: z.uuid(), userId: z.uuid() });
type Payload = z.infer<typeof payloadSchema>;

const add = (a: AiUsage, b: AiUsage): AiUsage => ({
  model: b.model ?? a.model,
  costUsd: a.costUsd == null && b.costUsd == null ? null : (a.costUsd ?? 0) + (b.costUsd ?? 0),
});

/** Why a lookup cannot happen, in the screens' codes. */
function codeOf(error: unknown): string {
  if (!AiError.isAiError(error)) return 'LOOKUP_FAILED';
  if (error.code === 'AI_TOOL_DISABLED') return 'WEB_SEARCH_OFF';
  if (error.code === 'AI_CAPABILITY_UNSUPPORTED' || error.code === 'AI_MODEL_NOT_ENABLED') return 'WEB_SEARCH_UNSUPPORTED';
  if (error.code === 'AI_RATE_LIMITED') return 'AI_LIMIT';
  return error.code;
}

/**
 * Looks one product up with the provider's own web search, as the person who
 * asked: a search, then the answer put into the fields, each with its page.
 * The app opens no address. Server only; nothing found is logged.
 */
@Injectable()
export class CaptureLookupHandler implements JobHandler, OnModuleInit {
  readonly type = CAPTURE_LOOKUP_JOB;
  readonly label = 'Look an item up on the web';
  readonly profile = { maxRuntimeMs: 5 * 60_000, maxAttempts: 3 };
  private readonly logger = new Logger(CaptureLookupHandler.name);

  constructor(
    private readonly registry: JobHandlerRegistry,
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    /** Absent when the AI slice is not mounted. */
    @Optional() private readonly ai?: AiService,
    @Optional() @Inject(AI_PRICING) private readonly pricing?: AiPricing,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async process(job: Job): Promise<void> {
    const payload = payloadSchema.parse(job.payload);
    try {
      await this.look(job, payload);
    } catch (error) {
      const lastAttempt = job.attempts >= this.profile.maxAttempts;
      if (AiError.isAiError(error)) {
        // A minute's limit passes; a day's or a month's budget does not.
        const passing = error.code === 'AI_RATE_LIMITED' && (error.getResponse().details as { window?: string } | undefined)?.window === 'minute';
        if (passing && job.rateLimitHits < this.config.get<number>('jobs.rateLimitMaxHits', 10)) throw error.toRateLimitError() ?? error;
        if (error.code === 'AI_PROVIDER_UNAVAILABLE' && !lastAttempt) throw error;
      } else if (!lastAttempt) throw error;
      const code = codeOf(error);
      this.logger.warn(`job ${job.id}: lookup ${payload.lookupId} failed (${code})`);
      await this.finish(payload, { status: 'failed', code });
    }
  }

  private async look(job: Job, payload: Payload): Promise<void> {
    const { orgId, lookupId, userId } = payload;
    const row = await this.prisma.runInOrg(orgId, (tx) =>
      tx.itemLookup.findFirst({ where: { id: lookupId, status: 'waiting' }, select: { input: true } }),
    );
    if (!row) return;
    if (!this.ai) return this.finish(payload, { status: 'failed', code: 'AI_DISABLED' });
    const input = lookupInputSchema.parse(row.input);
    const client = this.ai.forUser(userId, { orgId, jobId: job.id, feature: ITEM_LOOKUP_FEATURE_ID });

    const found = await client.respond({
      instructions: SEARCH_INSTRUCTIONS,
      input: JSON.stringify(input),
      tools: [{ type: 'web_search', searchContextSize: 'low' }],
    });
    let usage = await usageOf(this.pricing, found);
    const citations = found.output.flatMap((item) => (item.type === 'message' ? (item.citations ?? []) : []));
    const text = found.output.flatMap((item) => (item.type === 'message' ? [item.text] : [])).join('\n');
    const { notes, sources } = numbered(text, citations);

    let result: LookupResult = { products: [] };
    if (sources.length) {
      const structured = await askTwice(() =>
        client.respondStructured({
          schema: structureSchema,
          schemaName: 'item_lookup',
          instructions: STRUCTURE_INSTRUCTIONS,
          input: `Item asked about: ${JSON.stringify(input)}\nSources:\n${sources.map((url, index) => `[${index + 1}] ${url}`).join('\n')}\nNotes:\n${notes}`,
        }),
      );
      usage = add(usage, await usageOf(this.pricing, structured));
      result = readResult(structured.parsed, sources);
    }
    await this.finish(payload, { status: 'done', result: result as unknown as Prisma.InputJsonValue, ...usage });
  }

  private async finish({ orgId, lookupId }: Payload, data: Prisma.ItemLookupUpdateManyMutationInput): Promise<void> {
    await this.prisma.runInOrg(orgId, (tx) => tx.itemLookup.updateMany({ where: { id: lookupId, status: 'waiting' }, data: { ...data, finishedAt: new Date() } }));
  }
}
