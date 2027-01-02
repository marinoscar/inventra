// The rules of the search evaluation. Pure. See README.md.
//
// An answer to a text search is `{ items: [{ key, tier }] }`, in the order shown; to a
// picture search `{ same: [key], similar: [key] }`. `expect` empty means not owned.

export const KINDS = ['name', 'use', 'looks', 'alias', 'facts', 'absent', 'photo', 'photo-other'];
export const PICTURE_KINDS = ['photo', 'photo-other'];

/** The keys of the things a search is for. A `where` is read from the household itself. */
export function expected(query, things) {
  if (!query.where) return query.expect;
  const { month, place, moreThan } = query.where;
  return things
    .filter((thing) => (!month || thing.acquiredOn.startsWith(month)) && (!place || thing.place === place) && (moreThan === undefined || thing.quantity > moreThan))
    .map((thing) => thing.key);
}

/** One answer: `first`, `top3` or `missing`; for a thing not owned `clear` or `violation`. */
export function judge(query, wanted, answer) {
  const picture = PICTURE_KINDS.includes(query.kind);
  const shown = picture ? [...answer.same, ...answer.similar] : answer.items.map((item) => item.key);
  const result = { id: query.id, kind: query.kind, split: query.split };
  if (wanted.length === 0) {
    // Not owned: never a best match, never "Same one".
    const claimed = picture ? answer.same : answer.items.filter((item) => item.tier === 'exact').map((item) => item.key);
    return { ...result, outcome: claimed.length ? 'violation' : 'clear', claimed: claimed.slice(0, 3) };
  }
  const rank = shown.findIndex((key) => wanted.includes(key)) + 1;
  const outcome = rank === 1 ? 'first' : rank >= 2 && rank <= 3 ? 'top3' : 'missing';
  // Another of one's own things called the same one: counted, though the thing asked for is owned.
  const wrongSame = picture ? answer.same.filter((key) => !wanted.includes(key)) : [];
  return { ...result, outcome, rank: rank || null, shown: shown.slice(0, 3), ...(wrongSame.length ? { wrongSame } : {}) };
}

const percent = (part, whole) => (whole ? Math.round((1000 * part) / whole) / 10 : null);
const mean = (values) => (values.length ? Math.round((100 * values.reduce((sum, value) => sum + value, 0)) / values.length) / 100 : null);

function measure(cases) {
  const owned = cases.filter((one) => !['clear', 'violation'].includes(one.outcome));
  return {
    n: cases.length,
    first: percent(owned.filter((one) => one.outcome === 'first').length, owned.length),
    top3: percent(owned.filter((one) => ['first', 'top3'].includes(one.outcome)).length, owned.length),
    violations: cases.filter((one) => one.outcome === 'violation').length,
    seconds: mean(cases.map((one) => one.seconds ?? 0)),
  };
}

export function summarise(cases) {
  const of = (kinds) => measure(cases.filter((one) => kinds.includes(one.kind)));
  return {
    kinds: Object.fromEntries(KINDS.filter((kind) => cases.some((one) => one.kind === kind)).map((kind) => [kind, of([kind])])),
    words: of(KINDS.filter((kind) => !PICTURE_KINDS.includes(kind))),
    pictures: of(PICTURE_KINDS),
    violations: cases.filter((one) => one.outcome === 'violation').length,
  };
}

/** What of the bar is not met: words or pictures below `bar` percent in the first three, or a claim. */
export function failures(summary, bar) {
  const low = ['words', 'pictures'].filter((name) => summary[name].top3 !== null && summary[name].top3 < bar).map((name) => `${name}: ${summary[name].top3}% in the first three, ${bar}% wanted`);
  return [...low, ...(summary.violations ? [`${summary.violations} not owned shown as a best match or the same one`] : [])];
}

/** The newest earlier report of the same model over the same searches. */
export function findPrevious(reports, { model, cases }) {
  const ids = (list) => list.map((one) => one.id).sort().join();
  return reports.filter((report) => report.model === model && ids(report.cases) === ids(cases)).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
}

const pct = (value) => (value === null ? 'n/a' : `${value}%`);

export function formatReport(report, previous) {
  const line = (name, now, before) => {
    const was = before && before.top3 !== now.top3 ? ` (before ${pct(before.top3)}${before.top3 !== null && now.top3 < before.top3 - 5 ? ' WORSE' : ''})` : '';
    return `${name.padEnd(12)} ${String(now.n).padStart(3)}  first ${pct(now.first).padStart(6)}  first three ${pct(now.top3).padStart(6)}${was}  claimed ${now.violations}  ${now.seconds} s`;
  };
  const { summary } = report;
  const before = previous?.summary;
  return [
    `Model ${report.model}, split ${report.split}, ${report.createdAt}`,
    ...Object.entries(summary.kinds).map(([kind, now]) => line(kind, now, before?.kinds[kind])),
    line('words', summary.words, before?.words),
    ...(summary.pictures.n ? [line('pictures', summary.pictures, before?.pictures)] : []),
    `Not owned shown as best match or same one: ${summary.violations}${before ? ` (before ${before.violations})` : ''}`,
    `Cost $${report.costUsd.toFixed(4)}`,
    previous ? `Compared with ${previous.createdAt}.` : 'No earlier result of these searches with this model.',
  ].join('\n');
}
