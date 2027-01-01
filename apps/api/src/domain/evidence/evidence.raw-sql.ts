/** The evidence context's raw SQL, for the conformance suite's allowlist (paths are relative to `src/`). */
export const EVIDENCE_RAW_SQL = [
  {
    file: 'domain/evidence/evidence.service.ts',
    why: 'SELECT ... FOR SHARE / FOR UPDATE on one evidence row, which Prisma cannot express. Runs inside runInOrg, so row-level security confines it to the household.',
  },
  {
    file: 'domain/evidence/evidence.previews.ts',
    why: 'SELECT ... FOR UPDATE on one evidence row while its preview files are recorded, so a delete cannot miss them. Runs inside runInOrg.',
  },
  {
    file: 'domain/evidence/evidence-preview.job.ts',
    why: 'SELECT ... FOR UPDATE on one evidence row while the main pictures of its items are settled. Runs inside runInOrg.',
  },
  {
    file: 'domain/evidence/evidence.main.ts',
    why: "An advisory lock on one item's pictures, which Prisma cannot express. It reads no table; the key carries the household.",
  },
] as const;
