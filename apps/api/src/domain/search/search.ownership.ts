import type { ModelOwnershipDef } from '@marinoscar/platform-api/core';

export const SEARCH_MODEL_OWNERSHIP: readonly ModelOwnershipDef<'SearchEntry'>[] = [
  { model: 'SearchEntry', kind: 'org', rationale: "What one household's product or asset can be found by. Derived, and rebuilt from its sources." },
];
