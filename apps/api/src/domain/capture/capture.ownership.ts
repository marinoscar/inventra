import type { ModelOwnershipDef, UserOwnedModelDef } from '@marinoscar/platform-api/core';

export const CAPTURE_MODEL_OWNERSHIP: readonly ModelOwnershipDef<'CaptureSession' | 'CaptureGroup' | 'CapturePhoto' | 'Proposal' | 'ProposalPhoto' | 'CaptureAccept' | 'MatchRejection' | 'ItemLookup' | 'ItemCompletion'>[] = [
  { model: 'ItemCompletion', kind: 'org', rationale: 'What a file added to an item of a household says.' },
  { model: 'ItemLookup', kind: 'org', rationale: 'What the web said about a product a household has or may add.' },
  { model: 'CaptureSession', kind: 'org', rationale: "One capture of one household's photos." },
  { model: 'CaptureGroup', kind: 'org', rationale: 'Photos of a capture that are looked at together.' },
  { model: 'CapturePhoto', kind: 'org', rationale: 'A photo a capture looks at.' },
  { model: 'Proposal', kind: 'org', rationale: "Something a household's photo may show, waiting for a person." },
  { model: 'ProposalPhoto', kind: 'org', rationale: 'Which photos show a proposal.' },
  { model: 'CaptureAccept', kind: 'org', rationale: 'What one accept made, so it can be answered again and undone.' },
  { model: 'MatchRejection', kind: 'org', rationale: "What a household said is not one of its products." },
];

export const CAPTURE_USER_OWNED_MODELS: readonly UserOwnedModelDef<'CaptureSession' | 'Proposal' | 'MatchRejection' | 'ItemLookup' | 'ItemCompletion'>[] = [
  {
    model: 'ItemCompletion',
    actorFields: ['userId'],
    purge: 'detach',
    export: 'include',
    rationale: 'What a file added to an item says stays with the household; only the link to who added it is cleared.',
  },
  {
    model: 'ItemLookup',
    actorFields: ['userId'],
    purge: 'detach',
    export: 'include',
    rationale: 'What was looked up stays with the household; only the link to who asked is cleared.',
  },
  {
    model: 'CaptureSession',
    actorFields: ['userId'],
    purge: 'detach',
    export: 'include',
    rationale: "The household's captures stay when the person who made one leaves; only the link to them is cleared.",
  },
  {
    model: 'Proposal',
    actorFields: ['decidedByUserId'],
    purge: 'detach',
    export: 'include',
    rationale: "The decision stays with the household when the person who made it leaves; only the link to them is cleared.",
  },
  {
    model: 'MatchRejection',
    actorFields: ['createdByUserId'],
    purge: 'detach',
    export: 'include',
    rationale: 'What the household knows stays when the person who said it leaves; only the link to them is cleared.',
  },
];
