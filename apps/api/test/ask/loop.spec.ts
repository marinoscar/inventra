// The limits and checks of one answer, over the AI slice's real tool loop and
// its fake provider.
import { defineTool } from '@marinoscar/platform-api/ai';
import { HARNESS_USER } from '@marinoscar/platform-api/ai/testing';
import { z } from 'zod';

import { answer, collectSources, namesAnAmount, NOT_CONFIRMED, type AskLoop } from '../../src/domain/ask/loop';
import { calls, says, scripted } from './script';

const { harness, script, play } = scripted(HARNESS_USER);
const ran: string[] = [];
let onRun = () => {};
const find = defineTool({
  name: 'find_items',
  description: 'Find',
  parameters: z.strictObject({ words: z.string() }),
  execute: async ({ words }) => {
    ran.push(words);
    onRun();
    return { items: [{ productId: 'p-1', name: 'Invented bulb', quantity: 6 }] };
  },
});
const ask = (over: Partial<AskLoop> = {}) =>
  answer({
    client: harness.ai.forUser(HARNESS_USER),
    tools: [find],
    instructions: 'x',
    input: 'How many bulbs?',
    costLimitUsd: 0.1,
    signal: new AbortController().signal,
    ...over,
  });
const search = calls(['find_items', { words: 'bulb' }]);

beforeEach(() => {
  ran.length = 0;
  onRun = () => {};
});

it('keeps the ids the tools of this turn returned as sources', async () => {
  play(search, says('You have 6 bulbs.'));
  const result = await ask();
  expect(result).toMatchObject({ status: 'done', content: 'You have 6 bulbs.', sources: [{ type: 'product', id: 'p-1', name: 'Invented bulb' }] });
  expect(result.steps).toMatchObject([{ tool: 'find_items', label: 'Searched your things', outcome: 'ok' }]);
});

it('replaces an amount that no tool returned', async () => {
  play(says('You have 6 bulbs.'));
  expect(await ask()).toMatchObject({ status: 'done', errorCode: 'UNCONFIRMED', content: NOT_CONFIRMED, sources: [] });
  play(says('Which bulb do you mean?'));
  expect((await ask()).content).toBe('Which bulb do you mean?');
  expect([namesAnAmount('There are twelve.'), namesAnAmount('You have none'), namesAnAmount('Which one?')]).toEqual([true, true, false]);
  expect(collectSources({ error: 'x', choices: { items: [{ lotId: 'l-1', name: 'Bulb' }] } }).size).toBe(1);
});

it('stops at eight steps', async () => {
  play(search);
  const result = await ask();
  expect(result).toMatchObject({ status: 'done', errorCode: 'STEP_LIMIT' });
  expect(ran.length).toBeLessThanOrEqual(8);
  expect(result.steps.length).toBe(ran.length);
});

it('runs at most eight tools, however they are asked for', async () => {
  play(calls(...Array.from({ length: 12 }, () => ['find_items', { words: 'bulb' }] as [string, object])), says('Done.'));
  await ask();
  expect(ran).toHaveLength(8);
});

it('fails after its time', async () => {
  script.now = () => new Promise((done) => setTimeout(() => done(says('late')), 200));
  expect(await ask({ timeoutMs: 50 })).toMatchObject({ status: 'failed', errorCode: 'TIMEOUT', content: '' });
});

it('stops at the cost limit', async () => {
  play(search);
  const result = await ask({ pricing: { costFor: () => ({ amount: 0.06, currency: 'USD' }) } });
  expect(result).toMatchObject({ status: 'stopped', errorCode: 'COST_LIMIT' });
  expect(result.costUsd).toBeCloseTo(0.12);
  expect(ran).toHaveLength(2);
});

it('stops before the next tool, by the signal or the record', async () => {
  const stop = new AbortController();
  onRun = () => stop.abort();
  play(calls(['find_items', { words: 'one' }], ['find_items', { words: 'two' }]), says('Done.'));
  expect(await ask({ signal: stop.signal })).toMatchObject({ status: 'stopped', content: '' });
  expect(ran).toEqual(['one']);

  ran.length = 0;
  onRun = () => {};
  play(calls(['find_items', { words: 'one' }], ['find_items', { words: 'two' }]), says('Done.'));
  expect(await ask({ stopped: async () => ran.length > 0 })).toMatchObject({ status: 'stopped' });
  expect(ran).toEqual(['one']);
});

it('tells the model there is no such tool, and goes on', async () => {
  play(calls(['delete_everything', {}]), says('I cannot do that.'));
  const result = await ask();
  expect(result).toMatchObject({ status: 'done', content: 'I cannot do that.', steps: [{ tool: 'delete_everything', outcome: 'error' }] });
  expect(ran).toEqual([]);
});

it.each([
  ['Stop', 'stopped'],
  ['the time limit', 'failed'],
])('keeps a move that was still committing at %s, so it can be undone', async (how, status) => {
  const stop = new AbortController();
  const moved = { name: 'Invented drill', quantity: 1, from: [], to: ['Attic'], movementId: 'm-1', undoable: true };
  const move = defineTool({
    name: 'move_item',
    description: 'Move',
    parameters: z.strictObject({}),
    execute: async () => {
      if (how === 'Stop') stop.abort();
      await new Promise((done) => setTimeout(done, 150));
      return { moved };
    },
  });
  play(calls(['move_item', {}]), says('Done.'));
  const result = await ask({ tools: [move], signal: stop.signal, ...(how === 'Stop' ? {} : { timeoutMs: 50 }) });
  expect(result).toMatchObject({ status, moves: [moved], steps: [{ label: 'Moved it' }] });
});
