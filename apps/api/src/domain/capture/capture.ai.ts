/** What the capture jobs that call AI share: asking, costing and failing. */
import type { ConfigService } from '@nestjs/config';
import type { Logger } from '@nestjs/common';
import { AiError, type AiPricing } from '@marinoscar/platform-api/ai';
import type { Job } from '@marinoscar/platform-api/jobs';

import type { AiUsage } from './capture.results';

const unreadable = (error: unknown) => AiError.isAiError(error) && error.code === 'AI_STRUCTURED_OUTPUT_INVALID';

/** An answer that does not fit the schema is asked for once more. */
export function askTwice<R>(ask: () => Promise<R>): Promise<R> {
  return ask().catch((error: unknown) => {
    if (!unreadable(error)) throw error;
    return ask();
  });
}

export async function usageOf(
  /** Bound only by an app that has a price list. */
  pricing: AiPricing | undefined,
  response: { provider: string; model: string; usage: Partial<Record<'inputTokens' | 'outputTokens' | 'reasoningTokens' | 'cachedInputTokens', number>> },
): Promise<AiUsage> {
  const { inputTokens = 0, outputTokens = 0, reasoningTokens = 0, cachedInputTokens = 0 } = response.usage;
  // No price list, no cost: it is left unknown rather than guessed.
  const cost = await Promise.resolve(
    pricing?.costFor({
      provider: response.provider,
      modelId: response.model,
      operation: 'responses',
      requests: 1,
      inputTokens,
      outputTokens,
      reasoningTokens,
      cachedInputTokens,
      units: {},
    }),
  ).catch(() => null);
  return { model: response.model.slice(0, 120), costUsd: cost?.currency === 'USD' ? cost.amount : null };
}

/**
 * A limit defers the job and a passing provider failure is retried; whatever
 * cannot get better is written on the capture, which must never be left
 * `processing` with no job coming.
 */
export async function onAiJobError({
  job,
  sessionId,
  error,
  fail,
  config,
  logger,
  maxAttempts,
}: {
  job: Job;
  sessionId: string;
  error: unknown;
  fail: (code: string) => Promise<unknown>;
  config: ConfigService;
  logger: Logger;
  maxAttempts: number;
}): Promise<void> {
  const lastAttempt = job.attempts >= maxAttempts;
  if (unreadable(error)) {
    await fail('UNREADABLE_RESULT');
    return;
  }
  if (AiError.isAiError(error)) {
    const limit = error.code === 'AI_RATE_LIMITED';
    if (limit && job.rateLimitHits < config.get<number>('jobs.rateLimitMaxHits', 10)) {
      throw error.toRateLimitError() ?? error;
    }
    if (error.code === 'AI_PROVIDER_UNAVAILABLE' && !lastAttempt) throw error;
    logger.warn(`job ${job.id}: capture ${sessionId} failed (${error.code})`);
    await fail(error.code);
    return;
  }
  if (lastAttempt) await fail('IDENTIFY_FAILED');
  throw error;
}
