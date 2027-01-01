import type { ModelOwnershipDef, UserOwnedModelDef } from '@marinoscar/platform-api/core';

export const STOCK_MODEL_OWNERSHIP: readonly ModelOwnershipDef<'StockLot' | 'InventoryMovement' | 'MovementLine'>[] = [
  { model: 'StockLot', kind: 'org', rationale: "An amount of one household's product." },
  { model: 'InventoryMovement', kind: 'org', rationale: "One change to one household's inventory." },
  { model: 'MovementLine', kind: 'org', rationale: 'What a movement did to one lot or asset of the household.' },
];

export const STOCK_USER_OWNED_MODELS: readonly UserOwnedModelDef<'InventoryMovement'>[] = [
  {
    model: 'InventoryMovement',
    actorFields: ['actorUserId'],
    purge: 'detach',
    export: 'include',
    rationale: "The household's history stays when the person who made a change leaves; only the link to them is cleared.",
  },
];
