// What looking a product up on the web (`capture.lookup`) needs from a model.
// Registered by `./ai.slice.ts`; used by `domain/capture/lookup.job.ts`.
import type { AiFeatureDefinition } from '@marinoscar/platform-api/ai';

/** The feature id. Stable: never reuse it for something else. */
export const ITEM_LOOKUP_FEATURE_ID = 'item_lookup';

export const ITEM_LOOKUP_FEATURE: AiFeatureDefinition = {
  id: ITEM_LOOKUP_FEATURE_ID,
  label: 'Capture: look an item up on the web',
  group: 'Capture',
  needs: ['responses', 'structured_output', 'hosted_tools'],
  inputModalities: ['text'],
  providers: null,
};
