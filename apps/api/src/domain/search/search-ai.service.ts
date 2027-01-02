/**
 * Every call search makes to a model goes through here: as the person who asks,
 * on the server, through `AiService`. With AI off, no key or a limit reached,
 * the caller is told so and answers with words and facts alone.
 */
import { Injectable, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { AiError, AiService, UsableModelsService } from '@marinoscar/platform-api/ai';
import type { z } from 'zod';

import { SEARCH_EMBED_FEATURE_ID } from '../../platform/ai/search.features';
import { decodeVector, EMBEDDING, encodeVector, hashText } from './vectors';
import type { ServingModel } from './search-vectors';

export type Meaning = 'used' | 'off' | 'limit';

/** How long a question and its vector, or its reading, are kept. */
const KEEP_MS = 10 * 60_000;
const KEEP_MOST = 500;

export const meaningOff = (error: unknown): Meaning => (AiError.isAiError(error) && error.code === 'AI_RATE_LIMITED' ? 'limit' : 'off');

@Injectable()
export class SearchAi {
  private readonly kept = new Map<string, { until: number; value: unknown }>();

  constructor(
    private readonly moduleRef: ModuleRef,
    @Optional() private readonly ai?: AiService,
  ) {}

  /** Whether AI is on and this person can call the embedding model now; no provider is asked. */
  async canEmbed(userId: string, orgId: string): Promise<boolean> {
    if (!this.ai) return false;
    try {
      const usable = await this.moduleRef.get(UsableModelsService, { strict: false }).listForUser(userId, { orgId });
      return usable.some((model) => model.provider === EMBEDDING.provider && model.modelId === EMBEDDING.model);
    } catch {
      return false;
    }
  }

  /** What was answered for the same question in the last 10 minutes, else asked now. */
  private async remember<T>(key: string, ask: () => Promise<T>): Promise<T> {
    const held = this.kept.get(key);
    if (held && held.until > Date.now()) return held.value as T;
    const value = await ask();
    if (this.kept.size >= KEEP_MOST) this.kept.delete(this.kept.keys().next().value!);
    this.kept.set(key, { until: Date.now() + KEEP_MS, value });
    return value;
  }

  private client(userId: string, orgId: string, feature: string, jobId?: string) {
    if (!this.ai) throw new AiError('AI_DISABLED', 'AI is not available.');
    return this.ai.forUser(userId, { orgId, feature, jobId });
  }

  /** Vectors of these texts, in their order. */
  async embed(userId: string, orgId: string, texts: readonly string[], model: ServingModel = EMBEDDING, jobId?: string) {
    const client = this.client(userId, orgId, SEARCH_EMBED_FEATURE_ID, jobId);
    const { vectors } = await client.embed({
      provider: EMBEDDING.provider,
      model: model.model,
      input: [...texts],
      dimensions: model.dimensions,
    });
    return vectors.map(encodeVector);
  }

  /** A query's vector, kept for a while: the next page or the same words again cost nothing. */
  async queryVectors(userId: string, orgId: string, texts: readonly string[], model: ServingModel) {
    const key = hashText(JSON.stringify([userId, orgId, model.model, model.dimensions, texts]));
    return this.remember(key, async () => (await this.embed(userId, orgId, texts, model)).map(decodeVector));
  }

  /** A checked answer to a question; `cache` keeps it for the same question. */
  async ask<S extends z.ZodTypeAny>(
    userId: string,
    orgId: string,
    feature: string,
    request: { schema: S; schemaName: string; instructions: string; input: Parameters<ReturnType<AiService['forUser']>['respondStructured']>[0]['input']; reasoning?: { effort: 'low' } },
    { cache = false, timeoutMs = 20_000 } = {},
  ): Promise<z.output<S>> {
    const client = this.client(userId, orgId, feature);
    const ask = async () => (await client.respondStructured(request, { signal: AbortSignal.timeout(timeoutMs) })).parsed as z.output<S>;
    return cache ? this.remember(hashText(JSON.stringify([userId, orgId, feature, request.input])), ask) : ask();
  }
}
