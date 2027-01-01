import type { ModelOwnershipDef, UserOwnedModelDef } from '@marinoscar/platform-api/core';

export const EVIDENCE_MODEL_OWNERSHIP: readonly ModelOwnershipDef<'Evidence' | 'EvidenceLink'>[] = [
  { model: 'Evidence', kind: 'org', rationale: "One of a household's photos or documents." },
  { model: 'EvidenceLink', kind: 'org', rationale: 'What a file of the household supports.' },
];

export const EVIDENCE_USER_OWNED_MODELS: readonly UserOwnedModelDef<'Evidence'>[] = [
  {
    model: 'Evidence',
    actorFields: ['createdByUserId'],
    purge: 'detach',
    export: 'include',
    rationale: "The household's file stays when the person who added it leaves; only their name is removed from it.",
  },
];
