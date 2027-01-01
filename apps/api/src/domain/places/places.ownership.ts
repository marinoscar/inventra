import type { ModelOwnershipDef, UserOwnedModelDef } from '@marinoscar/platform-api/core';

/**
 * Household records: they belong to the organization and outlive the person who
 * added them (`created_by_user_id` is cleared, the record stays).
 */
export const PLACES_USER_OWNED_MODELS: readonly UserOwnedModelDef<'Property' | 'Place'>[] = (['Property', 'Place'] as const).map(
  (model) => ({
    model,
    actorFields: ['createdByUserId'],
    purge: 'detach',
    export: 'include',
    rationale: 'A household record: kept when the person who added it is deleted, with their name removed from it.',
  }),
);

export const PLACES_MODEL_OWNERSHIP: readonly ModelOwnershipDef<'Property' | 'Place'>[] = [
  { model: 'Property', kind: 'org', rationale: 'A property belongs to one household.' },
  { model: 'Place', kind: 'org', rationale: 'A place belongs to one household.' },
];
