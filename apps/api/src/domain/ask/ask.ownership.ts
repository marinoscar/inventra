import type { ModelOwnershipDef, UserOwnedModelDef } from '@marinoscar/platform-api/core';

export const ASK_MODEL_OWNERSHIP: readonly ModelOwnershipDef<'Conversation' | 'Message' | 'MessageStep' | 'ProposedChange'>[] = [
  { model: 'Conversation', kind: 'org', rationale: "One person's talk about one household's records." },
  { model: 'Message', kind: 'org', rationale: 'A message of such a conversation.' },
  { model: 'MessageStep', kind: 'org', rationale: 'A tool that ran for a message.' },
  { model: 'ProposedChange', kind: 'org', rationale: 'Changes to the household waiting to be confirmed.' },
];

export const ASK_USER_OWNED_MODELS: readonly UserOwnedModelDef<'Conversation' | 'ProposedChange'>[] = [
  {
    model: 'Conversation',
    ownerField: 'userId',
    purge: 'delete',
    export: 'include',
    rationale: "A person's own conversations: deleted with them, and part of their data export.",
  },
  {
    model: 'ProposedChange',
    ownerField: 'userId',
    purge: 'delete',
    export: 'include',
    rationale: 'Only the person who asked can confirm it: deleted with them, and part of their data export.',
  },
];
