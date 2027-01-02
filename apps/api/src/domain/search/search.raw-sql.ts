/** The search context's raw SQL, for the conformance suite's allowlist (paths are relative to `src/`). */
export const SEARCH_RAW_SQL = [
  {
    file: 'domain/search/search.service.ts',
    why: 'Full-text and trigram search joined to the inventory list, and the words to correct a typing mistake with, which Prisma cannot express. Runs inside runInOrg, so row-level security confines it to the household.',
  },
  {
    file: 'domain/search/search-index.ts',
    why: 'SELECT ... FOR UPDATE SKIP LOCKED on stale entries and one bulk update or insert of them, which Prisma cannot express. Runs inside runInOrg, so row-level security confines it to the household.',
  },
  {
    file: 'domain/search/search-vectors.ts',
    why: 'The entries whose embedded key differs from their own columns, which Prisma cannot express. Runs inside runInOrg, so row-level security confines it to the household.',
  },
] as const;
