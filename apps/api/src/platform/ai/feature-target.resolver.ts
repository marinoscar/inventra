// =============================================================================
// Which model an AI feature runs on when the caller names none
// =============================================================================
//
// The platform's default resolver knows only the user's `ai.defaultModel`, so a
// person with a working key and no default got "No model selected". This one
// (`AI_TARGET_RESOLVER`, bound by `AiHostModule`) keeps that behaviour and adds,
// for a call that names a registered feature and no model:
//
//   1. the user's default model, when it can serve the feature;
//   2. else the first model the user can call right now that can (enabled by an
//      administrator, on an enabled provider, reachable with the key that pays),
//      in `GET /api/ai/models` order;
//   3. else the user's default, so the platform's gates name what is wrong with
//      it, or `AI_MODEL_NOT_ENABLED` when there is none.
//
// A call that names a model, or no feature, is resolved as the platform does.
// =============================================================================

import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import {
  AiError,
  AiProviderRegistry,
  DefaultAiTargetResolver,
  getAiFeature,
  UsableModelsService,
  type AiFeatureDefinition,
  type AiTarget,
  type AiTargetContext,
  type AiTargetResolver,
} from '@marinoscar/platform-api/ai';
import { PLATFORM_PRISMA } from '@marinoscar/platform-api/core';

type Usable = Awaited<ReturnType<UsableModelsService['listForUser']>>[number];

@Injectable()
export class FeatureTargetResolver implements AiTargetResolver {
  constructor(private readonly moduleRef: ModuleRef) {}

  async resolve(ctx: AiTargetContext): Promise<AiTarget | null> {
    // Looked up at call time: the AI modules import this port's module, so they
    // cannot be injected into it.
    const registry = this.get<AiProviderRegistry>(AiProviderRegistry);
    const base = new DefaultAiTargetResolver(this.get(PLATFORM_PRISMA), registry);
    const feature = ctx.feature ? getAiFeature(ctx.feature) : undefined;
    if (!feature || ctx.userId === null || ctx.requested.model?.trim()) return base.resolve(ctx);

    const chosen = await base.resolve(ctx);
    const usable = await this.get<UsableModelsService>(UsableModelsService).listForUser(
      ctx.userId,
      ctx.orgId ? { orgId: ctx.orgId } : {},
    );
    const fitting = usable.filter(
      (model) =>
        (ctx.requested.provider === undefined || model.provider === ctx.requested.provider) &&
        serves(feature, model, registry),
    );
    if (chosen && fitting.some((model) => model.provider === chosen.provider && model.modelId === chosen.model)) {
      return chosen;
    }
    const [first] = fitting;
    if (first) return { provider: first.provider, model: first.modelId };
    if (chosen) return chosen;
    throw new AiError('AI_MODEL_NOT_ENABLED', 'No model you can use can serve this feature.', {
      details: { feature: feature.id, reason: 'no_usable_model' },
    });
  }

  private get<T>(token: unknown): T {
    return this.moduleRef.get<unknown, T>(token as symbol, { strict: false });
  }
}

/** The model has everything the feature declares, and its provider offers it. */
function serves(feature: AiFeatureDefinition, { provider, capabilities }: Usable, registry: AiProviderRegistry): boolean {
  return (
    (!feature.providers || feature.providers.includes(provider)) &&
    feature.needs.every((need) => capabilities.capabilities.includes(need) && registry.supports(provider, need)) &&
    (feature.inputModalities ?? []).every((modality) => capabilities.inputModalities.includes(modality))
  );
}
