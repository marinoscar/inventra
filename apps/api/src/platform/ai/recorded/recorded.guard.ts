// When the `recorded` AI provider may exist (#47). It answers from files instead
// of a model, for the end-to-end test. Imports nothing, so `main.ts` can ask
// before the application is built.

/** The directory of recorded answers, or null: only a process that runs as a test has one. */
export function recordedAiDirectory(env: NodeJS.ProcessEnv = process.env): string | null {
  return env.NODE_ENV === 'test' && env.AI_RECORDED_FIXTURES ? env.AI_RECORDED_FIXTURES : null;
}

/** Refuses to start a production deployment that asks for recorded answers. */
export function assertNoRecordedAiInProduction(env: NodeJS.ProcessEnv = process.env): void {
  if (env.NODE_ENV === 'production' && env.AI_RECORDED_FIXTURES) {
    throw new Error('AI_RECORDED_FIXTURES must not be set in production');
  }
}
