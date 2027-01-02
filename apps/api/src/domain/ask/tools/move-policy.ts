/**
 * When `move_item` moves at once. The rule is code, not an instruction to the
 * model: it reads only what the person typed in this turn, so words in a photo,
 * document, record or web page can never ask for a move.
 *
 * All of these must hold, else the tool proposes or offers the choices:
 * 1. the person's message is itself a request to move ("move the drill to the attic"), or says
 *    they did it ("I moved the drill to the attic"),
 *    and what the model passes is what that message says;
 * 2. exactly one item and exactly one existing place fit those words, and
 *    when the message says where from ("from the garage"), the item is there;
 * 3. it can be undone (#25): every move can, through `MovementsService.undo`.
 */
import { normalize, words } from '../../search/query-parse';

const REQUEST =
  /^(?:(?:(?:please|can you|could you|would you)[, ]+)*(?:please )?(?:move|put|take|bring|carry)|i(?: have|'ve)?(?: just)? (?:moved|put|took|brought|carried)) (?:(?:the|my|our|a|an) )?(.+?)(?: (?:from|out of) (?:(?:the|my|our) )?(.+?)(?= (?:to|into|onto) ))? (?:to|into|onto|in|on) (?:(?:the|my|our) )?(.+?)(?:[, ]+please)?\s*[.!?]*$/;
/** More than one thing or place, or words this cannot follow: a person confirms. */
const UNCLEAR = /[,;:"]|\b(?:and|or|from|not|to|it|them|this|that|these|those|all|everything|some)\b/;

export function parseMoveRequest(text: string): { item: string; to: string; from?: string } | null {
  const trimmed = text.trim();
  if (trimmed.length > 200 || /[\r\n]/.test(trimmed)) return null;
  const found = REQUEST.exec(normalize(trimmed).trim());
  if (!found) return null;
  // "I moved it there?" asks; it does not say.
  if (/^i\b/.test(normalize(trimmed)) && trimmed.endsWith('?')) return null;
  const [, item, from, to] = found as unknown as [string, string, string | undefined, string];
  if ([item, to, from ?? ''].some((part) => UNCLEAR.test(part))) return null;
  return from ? { item, from, to } : { item, to };
}

const ARTICLES = new Set(['the', 'my', 'our', 'a', 'an']);
const singular = (word: string) => (word.length > 3 ? word.replace(/s$/, '') : word);
export const meaningful = (phrase: string): string[] => words(phrase).filter((word) => !ARTICLES.has(word)).map(singular);

export function sameWords(a: string, b: string): boolean {
  const [left, right] = [new Set(meaningful(a)), new Set(meaningful(b))];
  return left.size > 0 && left.size === right.size && [...left].every((word) => right.has(word));
}

/** Every word of the phrase begins a word of these texts: no typing correction, no meaning. */
export function holds(texts: readonly string[], phrase: string): boolean {
  const own = texts.flatMap((text) => words(text));
  const wanted = meaningful(phrase);
  return wanted.length > 0 && wanted.every((word) => own.some((each) => each.startsWith(word)));
}

export interface MoveFacts {
  /** The person's message in this turn. */
  message: string | undefined;
  /** What the model passed; ids mean it chose, so a person confirms. */
  item: string | undefined;
  to: string | undefined;
  /** What fits: `at` is where it is, from the property down; `literal` when the words are really there, `named` when the name is exactly that. */
  items: readonly { literal: boolean; at?: readonly string[] }[];
  places: readonly { named: boolean }[];
}

export function mayMoveAtOnce({ message, item, to, items, places }: MoveFacts): boolean {
  const asked = message ? parseMoveRequest(message) : null;
  if (!asked || !item || !to || !sameWords(asked.item, item) || !sameWords(asked.to, to)) return false;
  const from = asked.from;
  if (from && !items[0]?.at?.some((name) => sameWords(name, from))) return false;
  return items.length === 1 && items[0]!.literal && places.length === 1 && places[0]!.named;
}
