import type { ModelOwnershipDef } from '@marinoscar/platform-api/core';

export const SEARCH_MODEL_OWNERSHIP: readonly ModelOwnershipDef<'SearchEntry' | 'SearchVector'>[] = [
  { model: 'SearchEntry', kind: 'org', rationale: "What one household's product or asset can be found by. Derived, and rebuilt from its sources." },
  { model: 'SearchVector', kind: 'org', rationale: "The meaning of one household's search entry. Derived, and made again from the entry." },
];
