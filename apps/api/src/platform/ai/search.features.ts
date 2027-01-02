// What search by meaning and by picture need from a model. Registered by
// `./ai.slice.ts`; used by `domain/search/`.
import type { AiFeatureDefinition } from '@marinoscar/platform-api/ai';

/** Feature ids are stable: never reuse one for something else. */
export const SEARCH_EMBED_FEATURE_ID = 'search_embed';
export const SEARCH_PARSE_FEATURE_ID = 'search_parse';
export const SEARCH_PHOTO_FEATURE_ID = 'search_photo';

export const SEARCH_FEATURES: readonly AiFeatureDefinition[] = [
  { id: SEARCH_EMBED_FEATURE_ID, label: 'Search: find by meaning', group: 'Search', needs: ['embeddings'], providers: null },
  { id: SEARCH_PARSE_FEATURE_ID, label: 'Search: understand a sentence', group: 'Search', needs: ['responses', 'structured_output'], providers: null },
  {
    id: SEARCH_PHOTO_FEATURE_ID,
    label: 'Search: find by picture',
    group: 'Search',
    needs: ['responses', 'structured_output', 'vision_input'],
    inputModalities: ['text', 'image'],
    providers: null,
  },
];
