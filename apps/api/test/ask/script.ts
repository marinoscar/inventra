// What a scripted model answers, for the platform's fake AI provider.
import { createAiRuntimeHarness, HARNESS_MODEL, HARNESS_PROVIDER, HARNESS_USER_KEY, type FakeAiScript } from '@marinoscar/platform-api/ai/testing';

export const calls = (...wanted: Array<[name: string, args: object]>) => ({
  output: wanted.map(([name, args], index) => ({ type: 'function_call' as const, callId: `call-${index}-${Math.random()}`, name, arguments: JSON.stringify(args) })),
  outputText: '',
});
export const says = (text: string) => ({ output: [{ type: 'message' as const, text }], outputText: text });

/** A harness whose model follows `script.now`, and which has a key for each of these people. */
export function scripted(...userIds: string[]) {
  const script: { now: Extract<FakeAiScript, (...args: never[]) => unknown> } = { now: () => says('') };
  const harness = createAiRuntimeHarness({
    // Only the conversation (the one with tools) is scripted. A photo reading
    // job started by an earlier turn runs when it likes and must not take a turn.
    fake: { responses: (req, ctx) => (req.tools?.length ? script.now(req, ctx) : says('')) },
    defaultModel: { provider: HARNESS_PROVIDER, modelId: HARNESS_MODEL },
  });
  for (const id of userIds) harness.addUserKey(id, HARNESS_USER_KEY, [HARNESS_MODEL]);
  /** One response per round-trip, the last one repeated. */
  const play = (...responses: Array<ReturnType<typeof says> | ReturnType<typeof calls>>) => {
    let next = 0;
    script.now = () => responses[Math.min(next++, responses.length - 1)]!;
  };
  return { harness, script, play };
}
