/** The stock context's raw SQL, for the conformance suite's allowlist (paths are relative to `src/`). */
export const STOCK_RAW_SQL = [
  {
    file: 'domain/stock/inventory.service.ts',
    why: 'The inventory list: one statement that groups lots, unions assets, filters, counts and pages, which Prisma cannot express. Runs inside runInOrg, so row-level security confines it to the household.',
  },
  {
    file: 'domain/stock/movements.service.ts',
    why: 'SELECT ... FOR UPDATE on the lots a movement changes, in id order, and on the movement an undo reverses, and an advisory lock on its idempotency key, which Prisma cannot express. Runs inside runInOrg, so row-level security confines it to the household.',
  },
] as const;
