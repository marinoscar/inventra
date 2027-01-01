import type { ModelOwnershipDef } from '@marinoscar/platform-api/core';

export const STOCK_MODEL_OWNERSHIP: readonly ModelOwnershipDef<'StockLot'>[] = [
  { model: 'StockLot', kind: 'org', rationale: "An amount of one household's product." },
];
