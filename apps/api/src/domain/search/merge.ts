/**
 * Puts the words' list and the meaning's list together (#40). Pure.
 *
 * - An exact code, model or name stays first.
 * - Facts filter Best matches; what fits the words or the meaning but not the
 *   facts is listed under Also related.
 * - Lists are merged by rank (reciprocal rank fusion), each thing once.
 */
const RRF_K = 60;

/** Each id once, by the sum of 1/(k + rank) over the lists that hold it. */
export function fuse(...lists: readonly (readonly string[])[]): string[] {
  const score = new Map<string, number>();
  for (const list of lists) {
    list.forEach((id, rank) => score.set(id, (score.get(id) ?? 0) + 1 / (RRF_K + rank + 1)));
  }
  // A Map keeps first-seen order, and the sort is stable: equal scores stay in it.
  return [...score.keys()].sort((a, b) => score.get(b)! - score.get(a)!);
}

export interface Lists {
  /** A code, model or name exactly as typed. */
  pinned: readonly string[];
  /** Facts hold: every word found; some words found; near in meaning. */
  words: readonly string[];
  partial: readonly string[];
  near: readonly string[];
  /** Facts do not hold: words found, or near in meaning. */
  otherWords: readonly string[];
  otherNear: readonly string[];
}

export function merge({ pinned, words, partial, near, otherWords, otherNear }: Lists): { best: string[]; related: string[] } {
  const best = [...new Set([...pinned, ...fuse(words, near)])];
  const taken = new Set(best);
  const related = fuse(partial, otherWords, otherNear).filter((id) => !taken.has(id));
  return { best, related };
}
