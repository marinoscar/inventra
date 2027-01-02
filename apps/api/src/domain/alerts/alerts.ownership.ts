import type { ModelOwnershipDef } from '@marinoscar/platform-api/core';

export const ALERTS_MODEL_OWNERSHIP: readonly ModelOwnershipDef<'StockAlert' | 'StockAlertRun'>[] = [
  { model: 'StockAlert', kind: 'org', rationale: "Something of one household's that expires or runs low." },
  { model: 'StockAlertRun', kind: 'org', rationale: 'Which days one household has been checked.' },
];
