// The AI slice: the provider gateway (OpenAI, Anthropic, Gemini, and any
// OpenAI-compatible endpoint), keys at three tiers (the user's own, the
// organization's, the deployment's), the model catalogue, policy, usage
// accounting, and the admin Config, Models and Usage pages. AI is OFF until an
// administrator switches it on at `/admin/settings/ai`.
//
// Server-side only: never import a provider SDK, never call AI from the
// browser, and an `ai.*` job is never node-eligible (CLAUDE.md, the AI rules).
import type { SystemSettingsNamespace, UserSettingsNamespace } from '@marinoscar/platform-api/settings';

import type { ApiSlice } from '../slices/slice';

export const aiSlice: ApiSlice = {
  id: 'ai',
  permissionSlices: ['ai'],
  contribute: () => {
    const ai = require('@marinoscar/platform-api/ai') as typeof import('@marinoscar/platform-api/ai');
    return {
      systemSettings: [ai.AI_SYSTEM_SETTINGS as SystemSettingsNamespace],
      userSettings: [ai.AI_USER_SETTINGS as UserSettingsNamespace],
      credentialPurposes: [ai.AI_CREDENTIAL_PURPOSE_DEF],
      // `AiModule.forRoot()` registers the same objects; listing them here only fixes the purge order.
      storagePrefixes: ai.AI_STORAGE_KEY_PREFIXES,
    };
  },
  register: () => {
    const { registerAiFeature } = require('@marinoscar/platform-api/ai') as typeof import('@marinoscar/platform-api/ai');
    const { CAPTURE_IDENTIFY_FEATURE } = require('./capture-identify.feature') as typeof import('./capture-identify.feature');
    registerAiFeature(CAPTURE_IDENTIFY_FEATURE);
    const { CAPTURE_PLACE_FEATURE } = require('./capture-place.feature') as typeof import('./capture-place.feature');
    registerAiFeature(CAPTURE_PLACE_FEATURE);
    const { CAPTURE_INVOICE_FEATURE } = require('./capture-invoice.feature') as typeof import('./capture-invoice.feature');
    registerAiFeature(CAPTURE_INVOICE_FEATURE);
    const { CAPTURE_COMPLETE_FEATURE } = require('./capture-complete.feature') as typeof import('./capture-complete.feature');
    registerAiFeature(CAPTURE_COMPLETE_FEATURE);
    const { ITEM_LOOKUP_FEATURE } = require('./item-lookup.feature') as typeof import('./item-lookup.feature');
    registerAiFeature(ITEM_LOOKUP_FEATURE);
    const { ASK_FEATURE } = require('./ask.feature') as typeof import('./ask.feature');
    registerAiFeature(ASK_FEATURE);
    const { SEARCH_FEATURES } = require('./search.features') as typeof import('./search.features');
    SEARCH_FEATURES.forEach(registerAiFeature);
  },
  modules: () => {
    const { AiModule } = require('./ai.config') as typeof import('./ai.config');
    return [AiModule];
  },
};
