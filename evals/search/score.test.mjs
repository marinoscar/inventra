// node --test evals/search/*.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { expected, failures, findPrevious, formatReport, judge, KINDS, summarise } from './score.mjs';

const read = (file) => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'));
const text = (kind, answer, wanted = ['drill']) => judge({ id: 'a', kind, split: 'tune' }, wanted, { items: answer });
const item = (key, tier = 'exact') => ({ key, tier });

test('the right item first, in the first three, or missing', () => {
  assert.equal(text('name', [item('drill')]).outcome, 'first');
  assert.equal(text('use', [item('saw'), item('awl'), item('drill', 'related')]).outcome, 'top3');
  assert.equal(text('use', [item('saw'), item('awl'), item('axe'), item('drill')]).outcome, 'missing');
  assert.equal(text('use', []).outcome, 'missing');
});

test('a thing not owned is never a best match, though it may be listed as related', () => {
  assert.equal(text('absent', [item('saw', 'related')], []).outcome, 'clear');
  assert.equal(text('absent', [item('saw', 'related'), item('awl')], []).outcome, 'violation');
});

test('a picture: similar counts for the place, "same" of a thing not owned is a violation', () => {
  const photo = (kind, wanted, same, similar) => judge({ id: 'p', kind, split: 'held' }, wanted, { same, similar });
  assert.equal(photo('photo', ['drill'], ['drill'], []).outcome, 'first');
  assert.equal(photo('photo', ['drill'], [], ['saw', 'drill']).outcome, 'top3');
  assert.deepEqual(photo('photo', ['drill'], ['saw', 'drill'], []).wrongSame, ['saw']);
  assert.equal(photo('photo-other', [], [], ['kettle']).outcome, 'clear');
  assert.equal(photo('photo-other', [], ['kettle'], []).outcome, 'violation');
});

test('the figures, the bar, and the comparison with the last run', () => {
  const cases = [
    { ...text('name', [item('drill')]), id: 'a', seconds: 1 },
    { ...text('use', []), id: 'b', seconds: 3 },
    { ...text('absent', [item('saw')], []), id: 'c' },
  ];
  const report = { model: 'm', split: 'tune', createdAt: '2027-01-02', costUsd: 0, cases, summary: summarise(cases) };
  assert.deepEqual([report.summary.words.top3, report.summary.words.violations, report.summary.pictures.n], [50, 1, 0]);
  assert.equal(failures(report.summary, 95).length, 2);
  assert.equal(failures(summarise([cases[0]]), 95).length, 0);
  const better = { ...report, createdAt: '2027-01-01', summary: summarise([cases[0]]) };
  assert.equal(findPrevious([{ ...better, model: 'other' }, { ...better, cases: [cases[0]] }], report), null);
  assert.equal(findPrevious([better], report).createdAt, '2027-01-01');
  assert.match(formatReport(report, better), /WORSE/);
});

test('the set: about a hundred searches over about 300 things, a third kept aside', () => {
  const { things, places } = read('./household.json');
  const { queries } = read('./queries.json');
  const keys = new Set(things.map((thing) => thing.key));
  assert.equal(keys.size, things.length);
  assert.ok(things.length >= 300 && things.every((thing) => places.includes(thing.place)));
  const count = (kind) => queries.filter((query) => query.kind === kind).length;
  assert.deepEqual(KINDS.map(count), [10, 20, 15, 10, 10, 5, 20, 10]);
  assert.equal(queries.filter((query) => query.split === 'held').length, 30);
  for (const query of queries) {
    const wanted = expected(query, things);
    assert.ok(wanted.every((key) => keys.has(key)), query.id);
    assert.equal(wanted.length === 0, ['absent', 'photo-other'].includes(query.kind), query.id);
    if (query.picture) assert.ok(readFileSync(new URL(`./images/${query.id}.jpg`, import.meta.url)).length, query.id);
  }
});
