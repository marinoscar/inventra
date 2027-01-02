// What answering in a conversation (`ask`) needs from a model. Registered by
// `./ai.slice.ts`; used by `domain/ask/conversations.service.ts`.
import type { AiFeatureDefinition } from '@marinoscar/platform-api/ai';

/** The feature id. Stable: never reuse it for something else. */
export const ASK_FEATURE_ID = 'ask';

export const ASK_FEATURE: AiFeatureDefinition = {
  id: ASK_FEATURE_ID,
  label: 'Ask: answer questions from your records',
  group: 'Ask',
  needs: ['responses', 'tools'],
  inputModalities: ['text'],
  providers: null,
};
