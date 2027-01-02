// The runner with the fake provider: no key, no network, no cost. It needs the
// built API (`npm run build --workspace=api`), and is skipped without it.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const skip = !existsSync(new URL('../../apps/api/dist/domain/capture/matcher.js', import.meta.url)) && 'build the API first';
const CASES = '001-hammer,077-dated-detergent';

async function run(args, env = {}, send) {
  const { main } = await import('../../scripts/eval-capture.mjs');
  const lines = [];
  const code = await main(args, { env, send, log: (line) => lines.push(line) });
  return { code, text: lines.join('\n') };
}

test('a fake run is scored, stored and compared with the last', { skip }, async (t) => {
  const results = mkdtempSync(join(tmpdir(), 'eval-capture-'));
  t.after(() => rmSync(results, { recursive: true, force: true }));
  const args = ['--provider', 'fake', '--cases', CASES, '--results', results];
  const first = await run(args);
  assert.equal(first.code, 0, first.text);
  assert.match(first.text, /Expected cost: about \$0\.0000/);
  assert.match(first.text, /No earlier result/);
  const second = await run(args);
  assert.match(second.text, /Objects found: 100% \(before 100%, 0\)/);
  const files = readdirSync(results);
  assert.equal(files.length, 2);
  const report = JSON.parse(readFileSync(join(results, files[0]), 'utf8'));
  assert.deepEqual([report.provider, report.model, report.summary.cases], ['fake', 'fake', 2]);
  assert.equal(report.summary.knownAgain, 100);
});

test('stops at the cost limit, before and during a run', { skip }, async () => {
  const priced = ['--provider', 'fake', '--cases', CASES, '--no-store', '--input-price', '10', '--output-price', '10'];
  const refused = await run([...priced, '--max-cost', '0.0001']);
  assert.equal(refused.code, 2);
  assert.match(refused.text, /above --max-cost\. Nothing was sent/);
  // An answer that cost far more than expected: the next picture is not sent.
  let sent = 0;
  const dear = async () => {
    sent += 1;
    return { usage: { input_tokens: 90_000, output_tokens: 0 }, read: () => ({ objects: [] }) };
  };
  const stopped = await run([...priced, '--max-cost', '0.92'], {}, dear);
  assert.equal(stopped.code, 2);
  assert.match(stopped.text, /Stopped at the cost limit after 1 picture/);
  assert.equal(sent, 1);
});

test('a real provider needs a key, prices and a limit, and never runs in CI', { skip }, async () => {
  const real = ['--provider', 'anthropic', '--model', 'invented-model'];
  assert.match((await run(real)).text, /--input-price is required/);
  const priced = [...real, '--input-price', '1', '--output-price', '1', '--max-cost', '1'];
  assert.match((await run(priced)).text, /Set ANTHROPIC_API_KEY/);
  assert.match((await run(priced, { CI: 'true', ANTHROPIC_API_KEY: 'invented' })).text, /never called from CI/);
});
