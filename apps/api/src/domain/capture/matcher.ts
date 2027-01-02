/**
 * Is a thing seen in a photo something the household already has? Pure (no
 * database, no Nest; the only runtime import is the category registry), so it is
 * tested on its own and the evaluation script runs the same code as the job.
 *
 * The first rule that finds a candidate decides:
 *
 * 1. the same barcode: `match`;
 * 2. the same brand and model number, ignoring case, spaces and dashes: `match`;
 * 3. the same name at the same spot of the very same photo, with no other
 *    brand, model, category or attribute: `match` (the photo was added before,
 *    so this is the thing it showed). Of several, the one whose region fits best;
 * 4. the same category, equal values for every attribute both have (at least
 *    one), and a similar name: `likely`;
 * 5. a similar name alone: `possible`.
 *
 * A similar name alone never makes a `match`. A conflicting attribute (E26 against
 * E12) rules a candidate out of rules 3 to 5, whatever the name. A barcode and
 * a model number name one exact product, so rules 1 and 2 do not look at the
 * attributes, which may be the model's guess. An archived product and a pair
 * somebody called different are never offered.
 */
import { CATEGORIES, type Attributes } from '@app/shared';

import type { Match, Question } from './capture.schemas';

/** What was seen: the values of a proposal. */
export interface MatchSubject {
  name: string;
  alsoCalled?: readonly string[] | null;
  brand?: string | null;
  model?: string | null;
  categoryId?: string | null;
  attributes?: Attributes | null;
  labelText?: string | null;
  extraDetails?: ReadonlyArray<{ label: string; value: string }> | null;
  /** The stored photos (evidence ids) it was seen on, and where on each. */
  seenOn?: ReadonlyArray<{ evidenceId: string; box: Box | null }>;
}

/** A product the household has. */
export interface MatchCandidate {
  id: string;
  name: string;
  alsoCalled?: readonly string[] | null;
  brand?: string | null;
  model?: string | null;
  categoryId?: string | null;
  attributes?: Attributes | null;
  /** Its barcodes and QR codes. */
  codes?: readonly string[];
  archived?: boolean;
  /** The stored photos already proof of it or of one of its assets, with the regions (null: the whole photo). */
  shownIn?: ReadonlyMap<string, ReadonlyArray<Box | null>>;
}

/** Part of a photo, from 0 to 1. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** How much two regions must overlap (intersection over union) to show one thing. */
const SAME_SPOT = 0.3;

/** 0 to 1; where either is the whole photo, just enough to count and less than a region that fits. */
function overlap(a: Box | null, b: Box | null): number {
  if (!a || !b) return SAME_SPOT;
  const width = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const height = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  const shared = Math.max(0, width) * Math.max(0, height);
  return shared / (a.w * a.h + b.w * b.h - shared || 1);
}

/** The best overlap of the subject with what is proof of the candidate, over the photos both have. */
function spotOf(subject: MatchSubject, candidate: MatchCandidate): number {
  let best = 0;
  for (const { evidenceId, box } of subject.seenOn ?? []) {
    for (const region of candidate.shownIn?.get(evidenceId) ?? []) best = Math.max(best, overlap(box, region));
  }
  return best >= SAME_SPOT ? best : 0;
}

/** Both say a brand, model or category, and another one. */
function otherThing(subject: MatchSubject, candidate: MatchCandidate): boolean {
  const differs = (a: string | null | undefined, b: string | null | undefined) => Boolean(tight(a) && tight(b) && tight(a) !== tight(b));
  return differs(subject.brand, candidate.brand) || differs(subject.model, candidate.model) || differs(subject.categoryId, candidate.categoryId);
}

/** How alike two names must be: shared words, from 0 to 1 (Dice). */
export const SIMILAR_NAME = 0.6;
const MAX_LIKELY = 10;
const MAX_POSSIBLE = 3;
export const MAX_CHOICES = 3;

const STOP_WORDS = new Set(['a', 'an', 'and', 'for', 'of', 'the', 'with']);

const singular = (word: string): string => {
  if (word.length > 4 && word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (/(ss|x|ch|sh)es$/.test(word)) return word.slice(0, -2);
  return word.length > 3 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word;
};

/** The words of a name; letters and numbers are split ("40mm" is "40" and "mm"). */
function words(name: string): Set<string> {
  const plain = name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
  const found = plain.match(/\p{L}+|\d+(?:\.\d+)?/gu) ?? [];
  return new Set(found.filter((word) => !STOP_WORDS.has(word)).map(singular));
}

const numbers = (set: ReadonlySet<string>) => [...set].filter((word) => /^\d/.test(word)).sort().join(' ');

interface Named {
  words: Set<string>;
  numbers: string;
}

/**
 * The words of each name of a thing, worked out once: the same products are
 * compared with every proposal. A thing given here is not changed afterwards.
 */
const known = new WeakMap<object, Named[]>();

function namesOf(thing: Pick<MatchSubject, 'name' | 'alsoCalled'>): Named[] {
  let names = known.get(thing);
  if (!names) {
    names = [thing.name, ...(thing.alsoCalled ?? [])].map((name) => {
      const found = words(name);
      return { words: found, numbers: numbers(found) };
    });
    known.set(thing, names);
  }
  return names;
}

function alike(left: Named, right: Named): number {
  if (left.words.size === 0 || right.words.size === 0) return 0;
  // "M4 screws" and "M6 screws" share most words and are not the same thing.
  if (left.numbers && right.numbers && left.numbers !== right.numbers) return 0;
  let shared = 0;
  for (const word of left.words) if (right.words.has(word)) shared += 1;
  return (2 * shared) / (left.words.size + right.words.size);
}

/** The best likeness over the names and other names of both. */
export function similarity(a: Pick<MatchSubject, 'name' | 'alsoCalled'>, b: Pick<MatchSubject, 'name' | 'alsoCalled'>): number {
  let best = 0;
  const theirs = namesOf(b);
  for (const mine of namesOf(a)) for (const other of theirs) best = Math.max(best, alike(mine, other));
  return best;
}

/** A digit code of any width (UPC-A is EAN-13 with a 0 in front) in one form. */
const canonicalCode = (code: string) => (/^\d{8,14}$/.test(code) ? code.padStart(14, '0') : code);

/** The codes printed on the thing: runs of digits in the label, and extra detail values. */
export function codesOf(subject: Pick<MatchSubject, 'labelText' | 'extraDetails'>): Set<string> {
  const found = new Set<string>();
  const details = (subject.extraDetails ?? []).map((detail) => detail.value.trim());
  for (const text of [subject.labelText ?? '', ...details]) {
    for (const run of text.match(/(?<!\d)\d(?: ?\d){7,13}(?!\d)/g) ?? []) {
      const digits = run.replaceAll(' ', '');
      if ([8, 12, 13, 14].includes(digits.length)) found.add(canonicalCode(digits));
    }
  }
  for (const value of details) if (value.length >= 6) found.add(canonicalCode(value));
  return found;
}

/** Only the digit codes of `codesOf`: a detail such as a material is no barcode between two things seen. */
export const barcodesOf = (subject: Pick<MatchSubject, 'labelText' | 'extraDetails'>): string[] =>
  [...codesOf(subject)].filter((code) => /^\d{14}$/.test(code));

const tight = (value: string | null | undefined) => (value ?? '').toLowerCase().replace(/[\s\p{Pd}]+/gu, '');

const plainValue = (value: string | number | boolean) => (typeof value === 'string' ? value.trim().toLowerCase() : value);

/** The attributes both have: whether any differs, and the labels of the equal ones. */
function compareAttributes(subject: MatchSubject, candidate: MatchCandidate) {
  const definitions = CATEGORIES.find((category) => category.id === subject.categoryId)?.attributes ?? [];
  const units = new Set(definitions.flatMap((definition) => definition.unitKey ?? []));
  const theirs = candidate.attributes ?? {};
  const shared: string[] = [];
  let conflict = false;
  for (const [key, value] of Object.entries(subject.attributes ?? {})) {
    const other = theirs[key];
    if (other === undefined) continue;
    if (plainValue(value) !== plainValue(other)) conflict = true;
    // A unit alone says nothing about the thing.
    else if (!units.has(key)) shared.push(definitions.find((definition) => definition.key === key)?.label ?? key);
  }
  return { conflict, shared };
}

const list = (items: readonly string[]) =>
  items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;

/** "Base" in the middle of a sentence is "base"; "USB" stays. */
const inSentence = (label: string) => (/^\p{Lu}\p{Ll}/u.test(label) ? label.charAt(0).toLowerCase() + label.slice(1) : label);

interface Found {
  candidate: MatchCandidate;
  reason: string;
  score: number;
}

const answer = (outcome: Match['outcome'], rule: Match['rule'], found: Found[], most: number): Match => {
  const sorted = [...found].sort(
    (a, b) => b.score - a.score || a.candidate.name.localeCompare(b.candidate.name) || a.candidate.id.localeCompare(b.candidate.id),
  );
  const candidates = sorted.slice(0, most).map(({ candidate, reason }) => ({ productId: candidate.id, name: candidate.name.slice(0, 200), reason }));
  return { outcome, rule, reason: candidates[0]?.reason ?? null, candidates };
};

/** `rejected`: the ids of the products somebody said this is not. */
export function matchThing(subject: MatchSubject, candidates: readonly MatchCandidate[], rejected: ReadonlySet<string> = new Set()): Match {
  const open = candidates.filter((candidate) => !candidate.archived && !rejected.has(candidate.id));
  const scored = open.map((candidate) => ({ candidate, score: similarity(subject, candidate) }));
  const with_ = (reason: string, fits: (candidate: MatchCandidate) => boolean): Found[] =>
    scored.filter(({ candidate }) => fits(candidate)).map((each) => ({ ...each, reason }));
  /** Two exact candidates are a choice for a person, not a `match`. */
  const exact = (rule: 'barcode' | 'model', found: Found[]) => answer(found.length > 1 ? 'likely' : 'match', rule, found, MAX_LIKELY);

  const codes = codesOf(subject);
  const coded = with_('Same barcode', (candidate) => (candidate.codes ?? []).some((code) => codes.has(canonicalCode(code.trim()))));
  if (coded.length) return exact('barcode', coded);

  const [brand, model] = [tight(subject.brand), tight(subject.model)];
  const modelled = brand && model ? with_('Same brand and model number', (c) => tight(c.brand) === brand && tight(c.model) === model) : [];
  if (modelled.length) return exact('model', modelled);

  const named = scored
    .filter(({ score }) => score >= SIMILAR_NAME)
    .map((each) => ({ ...each, ...compareAttributes(subject, each.candidate) }))
    .filter(({ conflict }) => !conflict);
  const spotted = named
    .filter(({ candidate, score }) => score === 1 && !otherThing(subject, candidate))
    .map((each) => ({ ...each, spot: spotOf(subject, each.candidate) }))
    .filter(({ spot }) => spot > 0);
  if (spotted.length) {
    const best = Math.max(...spotted.map(({ spot }) => spot));
    const pictured = spotted.filter(({ spot }) => spot > best - 0.1);
    return answer(pictured.length > 1 ? 'likely' : 'match', 'name', pictured.map(({ candidate, score }) => ({ candidate, score, reason: 'Same photo as before' })), MAX_LIKELY);
  }
  const likely = named
    .filter(({ candidate, shared }) => subject.categoryId && candidate.categoryId === subject.categoryId && shared.length > 0)
    .map(({ candidate, score, shared }) => ({ candidate, score, reason: `Same ${list(shared.map(inSentence))}`.slice(0, 200) }));
  if (likely.length) return answer('likely', 'attributes', likely, MAX_LIKELY);

  if (named.length) {
    return answer('possible', 'name', named.map(({ candidate, score }) => ({ candidate, score, reason: 'Similar name' })), MAX_POSSIBLE);
  }
  return { outcome: 'none', rule: null, reason: null, candidates: [] };
}

/** The product accepting would add to: only one `match` or one `likely`. */
export function proposedProduct(match: Match): string | null {
  const [first, second] = match.candidates;
  return (match.outcome === 'match' || match.outcome === 'likely') && first && !second ? first.productId : null;
}

/** Two or more likely: ask, do not guess. "Something else" is the screen's own choice. */
export function matchQuestion(match: Match): Question | null {
  if (match.outcome !== 'likely' || match.candidates.length < 2) return null;
  return {
    kind: 'choice',
    text: 'Which kind is it?',
    detail: 'You have more than one like it.',
    options: match.candidates.slice(0, MAX_CHOICES).map(({ productId, name }) => ({
      id: productId,
      label: name.slice(0, 100),
      values: { productId },
    })),
  };
}

/** Only matching asks which product it is. */
export const isMatchQuestion = (question: Question | null): boolean =>
  question?.options.some((option) => option.values.productId) ?? false;

/** What a thing is called and is, so that "It is different" is remembered the next time it is seen. */
export function thingKey({ categoryId, brand, model, name }: MatchSubject): string {
  return [categoryId ?? '', tight(brand), tight(model), [...words(name)].sort().join(' ')].join('|').slice(0, 300);
}
