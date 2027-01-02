// node --test evals/capture/*.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { asksPerson, compareReports, findPrevious, formatReport, matchObjects, nameMatch, scoreCase, scoreRun } from './score.mjs';

const want = (names, category, count = 1, more = {}) => ({ names, category, count, attributes: {}, shouldAsk: false, ...more });
const got = (name, category, quantity = 1, more = {}) => ({ name, category, quantity, countIsCertain: true, confidence: 0.9, attributes: {}, ...more });

const shelf = {
  id: 'shelf',
  objects: [
    want(['hammer'], 'tools'),
    want(['screw', 'screws'], 'hardware', 6, { attributes: { kind: 'screw' } }),
    want(['drill', 'cordless drill'], 'tools'),
  ],
  ignore: ['shelf'],
};
const empty = { id: 'empty', objects: [], ignore: ['table'] };
const heap = { id: 'heap', objects: [want(['nail'], 'hardware', null, { shouldAsk: true })] };
const cases = [shelf, empty, heap];
const run = (outcomes, createdAt = '2027-01-01', model = 'made-up') => scoreRun(cases, outcomes, { model, createdAt });

const perfect = [
  { caseId: 'shelf', costUsd: 0.02, seconds: 4, objects: [got('Claw hammer', 'tools'), got('Screws', 'hardware', 6, { attributes: { kind: 'screw' } }), got('Cordless drill', 'tools')] },
  { caseId: 'empty', costUsd: 0.01, seconds: 2, objects: [] },
  { caseId: 'heap', costUsd: 0.03, seconds: 6, objects: [got('nails', 'hardware', 40, { countIsCertain: false })] },
];

test('names match at their end only', () => {
  assert.equal(nameMatch('Batteries (AA)', ['battery']), 2);
  assert.equal(nameMatch('red claw hammer', ['hammer']), 1);
  assert.equal(nameMatch('claw hammer with wooden handle', ['claw hammer']), 2);
  assert.equal(nameMatch('hammer drill', ['hammer']), 0);
  assert.equal(nameMatch('screwdriver', ['driver']), 0);
});

test('a perfect run scores everything', () => {
  const { summary } = run(perfect);
  assert.equal(summary.found, 100);
  assert.equal(summary.extra, 0);
  assert.equal(summary.categoryRight, 100);
  assert.equal(summary.attributesRight, 100);
  assert.equal(summary.countExact, 100);
  assert.equal(summary.askedWhenShould, 100);
  assert.equal(summary.askedNeedlessly, 0);
  assert.equal(summary.emptyRight, 100);
  assert.equal(summary.costUsdPerPhoto.toFixed(3), '0.020');
  assert.equal(summary.secondsPerPhoto, 4);
});

test('missed and extra objects, wrong category, count off by one and needless questions', () => {
  const report = run([
    {
      caseId: 'shelf',
      objects: [
        got('hammer', 'general', 1, { confidence: 0.4 }),
        got('screw', 'hardware', 7),
        got('wooden shelf', 'furniture'),
        got('teapot', 'kitchen'),
      ],
    },
    { caseId: 'empty', objects: [got('table', 'furniture'), got('ghost', 'general')] },
    { caseId: 'heap', objects: [got('nails', 'hardware', 30)] },
  ]);
  const [first, second] = report.cases;
  assert.deepEqual(first.missed, ['drill']);
  assert.deepEqual(first.extra, ['teapot']);
  assert.equal(first.predicted, 3);
  assert.deepEqual(second.extra, ['ghost']);
  assert.equal(report.summary.found, 75);
  assert.equal(report.summary.extra, 40);
  assert.equal(report.summary.categoryRight, 66.7);
  assert.equal(report.summary.attributesRight, 0);
  assert.equal(report.summary.countExact, 50);
  assert.equal(report.summary.countWithinOne, 100);
  assert.equal(report.summary.askedWhenShould, 0);
  assert.equal(report.summary.askedNeedlessly, 50);
  assert.equal(report.summary.emptyRight, 0);
  assert.equal(report.summary.costUsdPerPhoto, null);
});

test('a failed or absent answer finds nothing and does not count as an empty picture', () => {
  const report = run([{ caseId: 'shelf', error: 'UNREADABLE_RESULT', objects: [got('hammer', 'tools')] }]);
  assert.equal(report.summary.failed, 3);
  assert.equal(report.summary.found, 0);
  assert.equal(report.summary.extra, null);
  assert.equal(report.summary.emptyRight, 0);
});

test('each predicted object is used once, and as many as possible are paired', () => {
  const expected = [want(['battery', 'aa battery'], 'batteries'), want(['aa battery'], 'batteries')];
  assert.deepEqual(matchObjects(expected, [got('AA battery', 'batteries'), got('battery', 'batteries')]), [1, 0]);
  assert.deepEqual(matchObjects(expected, [got('AA battery', 'batteries')]).filter((i) => i >= 0), [0]);
});

test('identical names are paired by their attributes', () => {
  const paint = (color) => want(['paint'], 'supplies', 1, { attributes: { color } });
  const blue = got('paint', 'supplies', 1, { attributes: { color: 'Blue' } });
  const red = got('paint', 'supplies', 1, { attributes: { color: 'red' } });
  assert.deepEqual(matchObjects([paint('red'), paint('blue')], [blue, red]), [1, 0]);
});

test('measures convert, any accepted value and count will do, and the date is an attribute', () => {
  const testCase = {
    id: 'label',
    objects: [
      want(['jug'], ['kitchen', 'general'], [4, 1], {
        attributes: { capacity: 1, capacity_unit: 'l', material: ['glass', 'plastic'] },
        expiresOn: '2027-06-30',
      }),
    ],
  };
  const score = (more, quantity = 1) => scoreCase(testCase, { objects: [got('jug', 'general', quantity, more)] }).found[0];
  const right = score({ attributes: { capacity: 1000, capacity_unit: 'ml', material: 'Plastic' }, expiresOn: '2027-06-30' }, 4);
  assert.deepEqual(right.attributes, { right: 3, total: 3, wrong: [] });
  assert.equal(right.categoryRight, true);
  assert.equal(right.countExact, true);
  const wrong = score({ attributes: { capacity: 1, capacity_unit: 'kg' } }, 9);
  assert.deepEqual(wrong.attributes.wrong, ['capacity', 'material', 'expiresOn']);
  assert.equal(wrong.countWithinOne, false);
});

test('the job rule, when given, decides whether the person is asked', () => {
  assert.equal(asksPerson(got('x', 'tools')), false);
  assert.equal(asksPerson(got('x', null)), true);
  assert.equal(asksPerson(got('x', 'tools', 1, { needsAnswer: true })), true);
});

test('the newest result of the same model is the one compared with', () => {
  const reports = [run(perfect, '2027-01-01'), run(perfect, '2027-02-01'), run(perfect, '2027-03-01', 'other')];
  assert.equal(findPrevious(reports, 'made-up').createdAt, '2027-02-01');
  assert.equal(findPrevious(reports, 'new'), null);
  assert.equal(compareReports(reports[0], null), null);
  assert.throws(() => compareReports(reports[0], reports[2]));
});

test('a fall of more than five points is marked, in the direction that is bad for the measure', () => {
  const before = run(perfect);
  const now = structuredClone(before);
  Object.assign(now.summary, { found: 94.9, categoryRight: 95, extra: 5.1, askedNeedlessly: 5, countExact: 100 });
  const comparison = compareReports(now, before);
  assert.deepEqual(comparison.worse, ['found', 'extra']);
  assert.equal(comparison.sameCases, true);
  const text = formatReport(now, comparison);
  assert.match(text, /Objects found: 94.9% \(before 100%, -5.1\) WORSE/);
  assert.match(text, /Category right: 95% \(before 100%, -5\)$/m);
  assert.match(formatReport(before), /No earlier result/);
  now.cases.pop();
  assert.equal(compareReports(now, before).sameCases, false);
});

test('whether the matcher knows an object again is scored only when the runner asked it', () => {
  const cases = [{ id: 'a', objects: [{ names: ['hammer'], category: 'tools', count: 1, shouldAsk: false }] }];
  const run = (object) => scoreRun(cases, [{ caseId: 'a', objects: [{ name: 'hammer', ...object }] }], { model: 'm', createdAt: 'now' });
  assert.equal(run({ knownAs: ['hammer'] }).summary.knownAgain, 100);
  assert.equal(run({ knownAs: [] }).summary.knownAgain, 0);
  assert.equal(run({}).summary.knownAgain, null);
});
