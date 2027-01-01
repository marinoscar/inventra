/** The places context's raw SQL, for the conformance suite's allowlist (paths are relative to `src/`). */
export const PLACES_RAW_SQL = [
  {
    file: 'domain/places/places.scope.ts',
    why: 'SELECT ... FOR UPDATE on a property row, which Prisma cannot express. Runs inside runInOrg, so row-level security confines it to the household.',
  },
] as const;
