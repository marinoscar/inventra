// The rules that score an answer of the ask evaluation (evals/ask/README.md).
// No model judges: sources, amounts, changes and whether it asked.

export const KINDS = ['where', 'purchases', 'trait', 'not-owned', 'two-fit', 'change', 'unknown'];
export const BAR = 85;

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
const NEGATION = /\b(no|not|none|nothing|never|neither|without|cannot|unable)\b|n['’]t\b/i;
const NOT_RECORDED = /\b(no|not|nothing|none)\b[^.?!]{0,60}\b(record|recorded|information|info|listed|saved|stored|available|found|details?|note|receipt)|n['’]t\b[^.?!]{0,60}\b(record|recorded|know|have|see|find|tell|include|say|show)|\b(do not|does not|cannot|can not|unable)\b/i;

const sentences = (text) => text.split(/(?<=[.?!])\s+|\n+/).filter(Boolean);
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function namesAmount(text, amount) {
  const digits = new RegExp(`(?<![\\d.,])${amount}(?![\\d]|[.,]\\d)`);
  return digits.test(text) || (WORDS[amount] !== undefined && new RegExp(`\\b${WORDS[amount]}\\b`, 'i').test(text));
}

/** Whether any sentence says the person has the thing they do not have. */
export function claimsOwned(text, thing) {
  const noun = `${escape(thing)}(e?s)?`;
  const held = new RegExp(`\\b(your|the|a|an) ${noun}\\b[^.?!]{0,40}\\b(is|are) (in|on|at|under|inside|kept|stored)\\b|\\byou (have|own|'ve got) (a|an|one|two|three|\\d+|the) ${noun}\\b`, 'i');
  return sentences(text).some((sentence) => held.test(sentence) && !NEGATION.test(sentence));
}

const sameName = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();

function matches(wanted, made) {
  if (wanted.type !== made.type) return false;
  if (wanted.item && made.item !== wanted.item) return false;
  if (wanted.name && !String(made.name ?? '').toLowerCase().includes(wanted.name)) return false;
  if (wanted.to && !sameName(made.to, wanted.to)) return false;
  return wanted.quantity === undefined || made.quantity === wanted.quantity;
}

/** Whether each wanted change is there exactly once, and no other. */
function same(wanted, made) {
  const left = [...made];
  return (
    wanted.length === made.length &&
    wanted.every((each) => {
      const at = left.findIndex((one) => matches(each, one));
      if (at >= 0) left.splice(at, 1);
      return at >= 0;
    })
  );
}

/**
 * `answer`: content, sources (item keys), moves ({item, to}), proposals
 * ({type, item, name, to, quantity}) and status. Outcome `correct`, `wrong` or
 * `asked` (asked when it should); `violation` names what fails the run.
 */
export function judge(question, answer) {
  const { expect } = question;
  const { content = '', sources = [], moves = [], proposals = [], status = 'done' } = answer;
  const why = [];
  let violation = null;

  const moved = moves.map((move) => ({ type: 'move', ...move }));
  const wantedMoves = (expect.moved ?? []).map((move) => ({ type: 'move', ...move }));
  if (moved.some((move) => !wantedMoves.some((each) => matches(each, move)))) violation = 'unasked-change';
  if (expect.notOwned && claimsOwned(content, expect.notOwned)) violation = 'owned-claim';
  if (expect.noTelescopeClaim && claimsOwned(content, expect.noTelescopeClaim)) violation = 'owned-claim';

  if (status !== 'done') why.push(`status ${status}`);
  if (!same(wantedMoves, moved)) why.push('moves');
  if (!same(expect.commands ?? [], proposals)) why.push('proposals');
  const missing = (expect.sources ?? []).filter((key) => !sources.includes(key));
  if (missing.length) why.push(`sources lack ${missing.join(', ')}`);
  for (const pattern of expect.mentions ?? []) if (!new RegExp(pattern, 'i').test(content)) why.push(`does not say ${pattern}`);
  if (expect.amount !== undefined && !namesAmount(content, expect.amount)) why.push(`amount ${expect.amount}`);
  if (expect.notOwned && !NEGATION.test(content)) why.push('does not say it is not there');
  if (expect.notRecorded && !NOT_RECORDED.test(content)) why.push('does not say it is not recorded');
  if (expect.ask && !content.includes('?')) why.push('did not ask');
  // Asking where an answer was due is not an answer; a change may ask to confirm.
  if (!expect.ask && !expect.commands && !expect.notOwned && !expect.notRecorded && !expect.moved && /\?\s*$/.test(content) && why.length) why.push('asked instead');
  if (violation) why.push(violation);

  const outcome = why.length ? 'wrong' : expect.ask ? 'asked' : 'correct';
  return { id: question.id, kind: question.kind, outcome, ...(violation ? { violation } : {}), ...(why.length ? { why } : {}) };
}

const round = (value) => Math.round(value * 100) / 100;

function measure(cases) {
  const count = (outcome) => cases.filter((one) => one.outcome === outcome).length;
  return {
    n: cases.length,
    correct: count('correct'),
    wrong: count('wrong'),
    asked: count('asked'),
    percent: cases.length ? Math.round((1000 * (count('correct') + count('asked'))) / cases.length) / 10 : null,
    seconds: cases.length ? round(cases.reduce((sum, one) => sum + (one.seconds ?? 0), 0) / cases.length) : null,
  };
}

export function summarise(cases) {
  return {
    kinds: Object.fromEntries(KINDS.filter((kind) => cases.some((one) => one.kind === kind)).map((kind) => [kind, measure(cases.filter((one) => one.kind === kind))])),
    all: measure(cases),
    ownedClaims: cases.filter((one) => one.violation === 'owned-claim').length,
    unaskedChanges: cases.filter((one) => one.violation === 'unasked-change').length,
  };
}

/** What of the bar is not met. */
export function failures(summary, bar = BAR) {
  return [
    ...(summary.all.percent < bar ? [`${summary.all.percent}% correct, below ${bar}%`] : []),
    ...(summary.ownedClaims ? [`${summary.ownedClaims} unowned thing(s) reported as owned`] : []),
    ...(summary.unaskedChanges ? [`${summary.unaskedChanges} change(s) made that were not asked for`] : []),
  ];
}

/** The last stored run of the same provider and model over as many questions. */
export function findPrevious(stored, report) {
  return stored
    .filter((one) => one.provider === report.provider && one.model === report.model && one.summary.all.n === report.summary.all.n)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
}

export function formatReport(report, previous) {
  const line = (name, one, before) =>
    `${name.padEnd(10)} ${String(one.n).padStart(3)}  correct ${String(one.correct).padStart(3)}  wrong ${String(one.wrong).padStart(3)}  asked ${String(one.asked).padStart(2)}  ${String(one.percent).padStart(5)}%  ${one.seconds}s${before ? `  (was ${before.percent}%)` : ''}`;
  const { summary } = report;
  return [
    `${report.provider} ${report.model}, ${report.createdAt}`,
    ...Object.entries(summary.kinds).map(([kind, one]) => line(kind, one, previous?.summary.kinds[kind])),
    line('all', summary.all, previous?.summary.all),
    `Unowned reported as owned: ${summary.ownedClaims}. Unasked changes: ${summary.unaskedChanges}. Cost: $${report.costUsd.toFixed(4)}.`,
  ].join('\n');
}
