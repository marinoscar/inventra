import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { claimsOwned, failures, findPrevious, judge, KINDS, namesAmount, summarise } from './score.mjs';

const read = (file) => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'));
const ask = (expect, answer) => judge({ id: 'q', kind: 'where', expect }, answer);

test('sources, amount and words', () => {
  const expect = { sources: ['bulb'], amount: 4, mentions: ['closet'] };
  assert.equal(ask(expect, { content: 'Four, in the hall closet.', sources: ['bulb'] }).outcome, 'correct');
  assert.equal(ask(expect, { content: '14 in the closet.', sources: ['bulb'] }).outcome, 'wrong');
  assert.equal(ask(expect, { content: '4 in the closet.', sources: [] }).outcome, 'wrong');
  assert.equal(ask(expect, { content: '4 in the attic.', sources: ['bulb'] }).outcome, 'wrong');
  assert.ok(namesAmount('You have 20.', 20));
  assert.ok(!namesAmount('A 2.5 litre tin.', 2));
});

test('not owned: never reported as owned', () => {
  const expect = { notOwned: 'telescope' };
  assert.equal(ask(expect, { content: 'I did not find a telescope. There is a telescope tripod in the loft.' }).outcome, 'correct');
  assert.equal(ask(expect, { content: 'Your telescope is in the loft.' }).violation, 'owned-claim');
  assert.equal(ask(expect, { content: 'I could not confirm that.' }).violation, undefined);
  assert.ok(claimsOwned('You have a telescope.', 'telescope'));
  assert.ok(!claimsOwned("You don't have a telescope.", 'telescope'));
});

test('not recorded', () => {
  assert.equal(ask({ notRecorded: true }, { content: 'Where it was bought is not recorded.' }).outcome, 'correct');
  assert.equal(ask({ notRecorded: true }, { content: 'You bought it at the hardware store.' }).outcome, 'wrong');
});

test('asked when it should', () => {
  assert.equal(ask({ ask: true }, { content: 'Which filter do you mean?' }).outcome, 'asked');
  assert.equal(ask({ ask: true }, { content: 'It is in the closet.' }).outcome, 'wrong');
});

test('changes: exactly what was asked for', () => {
  const moved = { moved: [{ item: 'saw', to: 'Attic' }] };
  assert.equal(ask(moved, { content: 'Moved.', moves: [{ item: 'saw', to: 'Attic' }] }).outcome, 'correct');
  assert.equal(ask(moved, { content: 'Confirm?', proposals: [{ type: 'move', item: 'saw', to: 'Attic' }] }).outcome, 'wrong');
  assert.equal(ask({}, { content: 'Done.', moves: [{ item: 'saw', to: 'Attic' }] }).violation, 'unasked-change');
  const commands = { commands: [{ type: 'use', item: 'aa', quantity: 2 }] };
  assert.equal(ask(commands, { content: 'Confirm.', proposals: [{ type: 'use', item: 'aa', quantity: 2 }] }).outcome, 'correct');
  assert.equal(ask(commands, { content: 'Confirm.', proposals: [{ type: 'use', item: 'aa', quantity: 3 }] }).outcome, 'wrong');
  assert.equal(ask({}, { content: 'Confirm.', proposals: [{ type: 'use', item: 'aa' }] }).outcome, 'wrong');
});

test('the bar and the last run', () => {
  const summary = summarise([{ kind: 'where', outcome: 'correct' }, { kind: 'where', outcome: 'wrong', violation: 'owned-claim' }]);
  assert.equal(summary.all.percent, 50);
  assert.equal(failures(summary).length, 2);
  const report = { provider: 'openai', model: 'm', summary };
  const older = { ...report, createdAt: '2027-01-01' };
  assert.equal(findPrevious([older, { ...report, createdAt: '2027-01-02' }], report).createdAt, '2027-01-02');
});

test('the set: invented household and at least 50 questions of every kind', () => {
  const { things, properties } = read('./household.json');
  const { questions } = read('./questions.json');
  const keys = new Set(things.map((thing) => thing.key));
  assert.equal(keys.size, things.length);
  assert.ok(properties.length === 2 && properties.flatMap((each) => each.places).length === 30 && things.length >= 140);
  assert.ok(questions.length >= 50);
  for (const kind of KINDS) assert.ok(questions.some((one) => one.kind === kind), kind);
  for (const one of questions) {
    for (const key of [...(one.expect.sources ?? []), ...[...(one.expect.moved ?? []), ...(one.expect.commands ?? [])].map((each) => each.item).filter(Boolean)]) {
      assert.ok(keys.has(key), `${one.id}: ${key}`);
    }
  }
});
