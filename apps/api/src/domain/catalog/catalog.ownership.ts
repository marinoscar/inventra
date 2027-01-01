import type { ModelOwnershipDef, UserOwnedModelDef } from '@marinoscar/platform-api/core';

const RATIONALE = 'A household record: kept when the person who wrote it is deleted, with their name removed from it.';

/** Household records: they belong to the organization and outlive the person who added them. */
export const CATALOG_USER_OWNED_MODELS: readonly UserOwnedModelDef<'Product' | 'Fact'>[] = [
  { model: 'Product', actorFields: ['createdByUserId'], purge: 'detach', export: 'include', rationale: RATIONALE },
  { model: 'Fact', actorFields: ['recordedByUserId'], purge: 'detach', export: 'include', rationale: RATIONALE },
];

export const CATALOG_MODEL_OWNERSHIP: readonly ModelOwnershipDef<'Product' | 'ProductCode' | 'Asset' | 'Fact'>[] = [
  { model: 'Product', kind: 'org', rationale: 'A product belongs to one household.' },
  { model: 'ProductCode', kind: 'org', rationale: "A code of one household's product." },
  { model: 'Asset', kind: 'org', rationale: 'An asset belongs to one household.' },
  { model: 'Fact', kind: 'org', rationale: "How one household's record is known." },
];
