import type { ModelOwnershipDef, UserOwnedModelDef } from '@marinoscar/platform-api/core';

export const STOCK_MODEL_OWNERSHIP: readonly ModelOwnershipDef<'StockLot' | 'InventoryMovement' | 'MovementLine' | 'Purchase' | 'PurchaseLine' | 'SellerReturnWindow'>[] = [
  { model: 'StockLot', kind: 'org', rationale: "An amount of one household's product." },
  { model: 'InventoryMovement', kind: 'org', rationale: "One change to one household's inventory." },
  { model: 'MovementLine', kind: 'org', rationale: 'What a movement did to one lot or asset of the household.' },
  { model: 'Purchase', kind: 'org', rationale: 'Where something of one household was bought.' },
  { model: 'PurchaseLine', kind: 'org', rationale: "One thing on a household's purchase." },
  { model: 'SellerReturnWindow', kind: 'org', rationale: 'How many days one household says a seller allows returns.' },
];

export const STOCK_USER_OWNED_MODELS: readonly UserOwnedModelDef<'InventoryMovement' | 'Purchase'>[] = [
  {
    model: 'InventoryMovement',
    actorFields: ['actorUserId'],
    purge: 'detach',
    export: 'include',
    rationale: "The household's history stays when the person who made a change leaves; only the link to them is cleared.",
  },
  {
    model: 'Purchase',
    actorFields: ['createdByUserId'],
    purge: 'detach',
    export: 'include',
    rationale: "The household's purchases stay when the person who recorded one leaves; only the link to them is cleared.",
  },
];
