/** The capture context's raw SQL, for the conformance suite's allowlist (paths are relative to `src/`). */
export const CAPTURE_RAW_SQL = [
  {
    file: 'domain/capture/capture.scope.ts',
    why: 'SELECT ... FOR UPDATE on the capture a change belongs to, and an advisory lock on an accept key, which Prisma cannot express. Runs inside runInOrg, so row-level security confines it to the household.',
  },
] as const;
