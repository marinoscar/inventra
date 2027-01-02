// Scoring of one identification run against the cases. Pure: no files, no network,
// no clock. The runner reads the cases, calls the model and passes the answers here.
import { createRequire } from 'node:module';

const { convert } = createRequire(import.meta.url)('../../packages/shared/units.js');

/** Percentage points by which a measure may fall before it is marked. */
export const WORSE_BY_POINTS = 5;

/** The percentage measures of a summary, and which direction is good. */
export const MEASURES = [
  { key: 'found', label: 'Objects found', higherIsBetter: true },
  { key: 'extra', label: 'Wrong extra objects', higherIsBetter: false },
  { key: 'categoryRight', label: 'Category right', higherIsBetter: true },
  { key: 'attributesRight', label: 'Attributes right', higherIsBetter: true },
  { key: 'countExact', label: 'Count exactly right', higherIsBetter: true },
  { key: 'countWithinOne', label: 'Count within one', higherIsBetter: true },
  { key: 'askedWhenShould', label: 'Asked when it should', higherIsBetter: true },
  { key: 'askedNeedlessly', label: 'Asked without need', higherIsBetter: false },
  { key: 'photosRight', label: 'Photos with the right object', higherIsBetter: true },
  { key: 'emptyRight', label: 'Empty pictures left empty', higherIsBetter: true },
  { key: 'knownAgain', label: 'Known again by the matcher', higherIsBetter: true },
];

const singular = (word) => {
  if (word.endsWith('ies') && word.length > 4) return `${word.slice(0, -3)}y`;
  if (/(x|ch|sh|ss)es$/.test(word)) return word.slice(0, -2);
  if (word.endsWith('s') && !word.endsWith('ss') && word.length > 2) return word.slice(0, -1);
  return word;
};

/** Lower case, no punctuation or bracketed notes, nothing after "with", singular words. */
export function normaliseName(name) {
  return String(name ?? '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/ with .*$/, '')
    .trim()
    .split(/\s+/)
    .map(singular)
    .join(' ');
}

/**
 * 2 when the name is an accepted one, 1 when it ends with one ("red claw hammer"),
 * else 0. The end, so that "hammer drill" is a drill and not a hammer.
 */
export function nameMatch(name, accepted) {
  const given = normaliseName(name);
  if (!given) return 0;
  let best = 0;
  for (const option of accepted.map(normaliseName)) {
    if (given === option) return 2;
    if (given.endsWith(` ${option}`)) best = 1;
  }
  return best;
}

const asList = (value) => (Array.isArray(value) ? value : [value]);
const plain = (value) => String(value).toLowerCase().replace(/\s+/g, ' ').trim();

function sameValue(given, accepted) {
  return asList(accepted).some((option) => {
    if (given === undefined || given === null) return false;
    if (typeof option === 'number') return Math.abs(Number(given) - option) <= Math.abs(option) * 0.01;
    if (typeof option === 'boolean') return given === option;
    return plain(given) === plain(option);
  });
}

/** A number with a unit is one attribute, right in any unit of the same kind. */
function sameMeasure(given, value, unit, givenUnit) {
  if (typeof given !== 'number' || !givenUnit) return false;
  try {
    return sameValue(convert(given, givenUnit, unit), value);
  } catch {
    return false;
  }
}

/** `{ right, total, wrong }` of the expected attributes and date of one found object. */
export function scoreAttributes(expected, predicted) {
  const wanted = expected.attributes ?? {};
  const given = predicted.attributes ?? {};
  const wrong = [];
  let total = 0;
  for (const [key, value] of Object.entries(wanted)) {
    if (key.endsWith('_unit') && key.slice(0, -5) in wanted) continue;
    total += 1;
    const unit = wanted[`${key}_unit`];
    const right = unit ? sameMeasure(given[key], value, unit, given[`${key}_unit`]) : sameValue(given[key], value);
    if (!right) wrong.push(key);
  }
  if (expected.expiresOn) {
    total += 1;
    if (String(predicted.expiresOn ?? '').slice(0, 10) !== expected.expiresOn) wrong.push('expiresOn');
  }
  return { right: total - wrong.length, total, wrong };
}

/** Whether the person would be asked about this proposal. `needsAnswer`, when given, decides. */
export function asksPerson(predicted) {
  if (typeof predicted.needsAnswer === 'boolean') return predicted.needsAnswer;
  return predicted.countIsCertain === false || !predicted.category || (predicted.confidence ?? 1) < 0.6;
}

const sameSet = (expected, given) => [...expected].sort().join() === [...given].sort().join();

const countOff = (expected, predicted) => Math.min(...asList(expected.count).map((count) => Math.abs((predicted.quantity ?? 1) - count)));

/**
 * Pairs expected objects with predicted ones by name, each used once. The best pairs
 * go first; then pairs are rearranged where that lets one more object be found.
 * Returns the index of the predicted object for each expected one, or -1.
 */
export function matchObjects(expected, predicted) {
  const options = expected.map((want) =>
    predicted
      .map((got, index) => {
        const name = nameMatch(got.name, want.names);
        if (!name) return null;
        const attributes = scoreAttributes(want, got);
        const category = asList(want.category).includes(got.category) ? 1 : 0;
        const count = want.count !== null && countOff(want, got) === 0 ? 1 : 0;
        return { index, score: name * 100 + category * 10 + attributes.right * 3 + count };
      })
      .filter(Boolean)
      .sort((a, b) => b.score - a.score),
  );
  const matched = expected.map(() => -1);
  const owner = new Map();
  const take = (want, index) => {
    matched[want] = index;
    owner.set(index, want);
  };
  options
    .flatMap((list, want) => list.map((option) => ({ want, ...option })))
    .sort((a, b) => b.score - a.score)
    .forEach(({ want, index }) => {
      if (matched[want] === -1 && !owner.has(index)) take(want, index);
    });
  const augment = (want, seen) =>
    options[want].some(({ index }) => {
      if (seen.has(index)) return false;
      seen.add(index);
      if (owner.has(index) && !augment(owner.get(index), seen)) return false;
      take(want, index);
      return true;
    });
  expected.forEach((_, want) => {
    if (matched[want] === -1) augment(want, new Set());
  });
  return matched;
}

/**
 * One case against one answer: `{ objects, costUsd?, seconds?, error? }`. A missing
 * or failed answer finds nothing.
 */
export function scoreCase(testCase, outcome) {
  const error = outcome ? outcome.error : 'no answer';
  const predicted = error ? [] : (outcome.objects ?? []);
  const matched = matchObjects(testCase.objects, predicted);
  const found = [];
  const missed = [];
  testCase.objects.forEach((want, i) => {
    const got = predicted[matched[i]];
    if (!got) {
      missed.push(want.names[0]);
      return;
    }
    const counted = want.count !== null;
    found.push({
      expected: want.names[0],
      name: got.name,
      categoryRight: asList(want.category).includes(got.category),
      attributes: scoreAttributes(want, got),
      countExact: counted ? countOff(want, got) === 0 : null,
      countWithinOne: counted ? countOff(want, got) <= 1 : null,
      shouldAsk: want.shouldAsk,
      asked: asksPerson(got),
      // Whether the matcher offered the product this object is; only when the runner asked it.
      known: got.knownAs ? got.knownAs.includes(want.names[0]) : null,
      // Several photos: whether exactly those that show it are kept with it.
      photosRight: want.photos ? sameSet(want.photos, got.photos ?? []) : null,
    });
  });
  const used = new Set(matched);
  const unused = predicted.filter((_, index) => !used.has(index));
  const ignored = unused.filter((got) => nameMatch(got.name, testCase.ignore ?? []) > 0);
  const extra = unused.filter((got) => !ignored.includes(got)).map((got) => got.name);
  return {
    id: testCase.id,
    ...(testCase.subject ? { subject: testCase.subject } : {}),
    ...(error ? { error } : {}),
    expected: testCase.objects.length,
    predicted: predicted.length - ignored.length,
    found,
    missed,
    extra,
    costUsd: outcome?.costUsd ?? null,
    seconds: outcome?.seconds ?? null,
  };
}

const percent = (part, whole) => (whole === 0 ? null : Math.round((part / whole) * 1000) / 10);
const rate = (list, test) => percent(list.filter(test).length, list.length);
const sum = (list) => list.reduce((total, value) => total + value, 0);
const mean = (values) => {
  const known = values.filter((value) => typeof value === 'number');
  return known.length === 0 ? null : sum(known) / known.length;
};

/** The totals of scored cases. A measure with nothing to measure is `null`. */
export function summarise(scored) {
  const found = scored.flatMap((one) => one.found);
  const counted = found.filter((one) => one.countExact !== null);
  const attributes = found.map((one) => one.attributes);
  const costs = scored.map((one) => one.costUsd).filter((value) => typeof value === 'number');
  return {
    cases: scored.length,
    failed: scored.filter((one) => one.error).length,
    expected: sum(scored.map((one) => one.expected)),
    foundCount: found.length,
    missedCount: sum(scored.map((one) => one.missed.length)),
    extraCount: sum(scored.map((one) => one.extra.length)),
    found: percent(found.length, sum(scored.map((one) => one.expected))),
    extra: percent(sum(scored.map((one) => one.extra.length)), sum(scored.map((one) => one.predicted))),
    categoryRight: rate(found, (one) => one.categoryRight),
    attributesRight: percent(sum(attributes.map((one) => one.right)), sum(attributes.map((one) => one.total))),
    countExact: rate(counted, (one) => one.countExact),
    countWithinOne: rate(counted, (one) => one.countWithinOne),
    askedWhenShould: rate(found.filter((one) => one.shouldAsk === true), (one) => one.asked),
    askedNeedlessly: rate(found.filter((one) => one.shouldAsk === false), (one) => one.asked),
    photosRight: rate(found.filter((one) => typeof one.photosRight === 'boolean'), (one) => one.photosRight),
    emptyRight: rate(scored.filter((one) => one.expected === 0), (one) => !one.error && one.extra.length === 0),
    knownAgain: rate(found.filter((one) => typeof one.known === 'boolean'), (one) => one.known),
    costUsd: sum(costs),
    costUsdPerPhoto: mean(costs),
    secondsPerPhoto: mean(scored.map((one) => one.seconds)),
  };
}

/** The report that is stored: `outcomes` are `{ caseId, objects, costUsd, seconds, error? }`. */
export function scoreRun(cases, outcomes, { model, createdAt }) {
  const byCase = new Map(outcomes.map((outcome) => [outcome.caseId, outcome]));
  const scored = cases.map((testCase) => scoreCase(testCase, byCase.get(testCase.id)));
  return { model, createdAt, summary: summarise(scored), cases: scored };
}

/** The newest stored report of the same model, or `null`. */
export function findPrevious(reports, model) {
  return reports.filter((report) => report.model === model).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
}

/**
 * How `current` differs from `previous`. `worse` marks a fall of more than
 * WORSE_BY_POINTS points in the measure's good direction. `sameCases` is false
 * when the two runs did not cover the same cases, so they compare only roughly.
 */
export function compareReports(current, previous) {
  if (!previous) return null;
  if (previous.model !== current.model) throw new Error(`Cannot compare ${current.model} with ${previous.model}.`);
  const ids = (report) => report.cases.map((one) => one.id).sort().join();
  const measures = MEASURES.flatMap(({ key, label, higherIsBetter }) => {
    const now = current.summary[key];
    const before = previous.summary[key];
    if (now === null || before === null || before === undefined) return [];
    const change = Math.round((now - before) * 10) / 10;
    return [{ key, label, before, now, change, worse: (higherIsBetter ? -change : change) > WORSE_BY_POINTS }];
  });
  return {
    previous: previous.createdAt,
    sameCases: ids(current) === ids(previous),
    measures,
    worse: measures.filter((one) => one.worse).map((one) => one.key),
  };
}

const shown = (value) => (value === null ? 'n/a' : `${value}%`);

/** The report as text for a terminal or a pull request. */
export function formatReport(report, comparison = null) {
  const { summary } = report;
  const lines = [
    `Model ${report.model}, ${report.createdAt}`,
    `${summary.cases} pictures (${summary.failed} failed). ${summary.foundCount} of ${summary.expected} objects found, ${summary.missedCount} missed, ${summary.extraCount} wrong extras.`,
    ...MEASURES.map(({ key, label }) => {
      const change = comparison?.measures.find((one) => one.key === key);
      const against = change ? ` (before ${change.before}%, ${change.change > 0 ? '+' : ''}${change.change})${change.worse ? ' WORSE' : ''}` : '';
      return `${label}: ${shown(summary[key])}${against}`;
    }),
    `Cost: $${summary.costUsd.toFixed(4)} in total, ${summary.costUsdPerPhoto === null ? 'n/a' : `$${summary.costUsdPerPhoto.toFixed(4)}`} a photo`,
    `Seconds a photo: ${summary.secondsPerPhoto === null ? 'n/a' : summary.secondsPerPhoto.toFixed(1)}`,
  ];
  if (!comparison) lines.push('No earlier result of this model to compare with.');
  else if (!comparison.sameCases) lines.push(`The result of ${comparison.previous} covered other cases, so the comparison is rough.`);
  return lines.join('\n');
}
