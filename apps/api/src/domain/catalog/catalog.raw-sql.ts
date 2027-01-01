/** The catalog context's raw SQL, for the conformance suite's allowlist (paths are relative to `src/`). */
export const CATALOG_RAW_SQL = [
  {
    file: 'domain/catalog/catalog.scope.ts',
    why: 'SELECT ... FOR UPDATE or FOR SHARE on a product row, which Prisma cannot express. Runs inside runInOrg, so row-level security confines it to the household.',
  },
  {
    file: 'domain/catalog/assets.service.ts',
    why: 'SELECT ... FOR UPDATE on an asset row during a movement, which Prisma cannot express. Runs inside runInOrg, so row-level security confines it to the household.',
  },
] as const;
