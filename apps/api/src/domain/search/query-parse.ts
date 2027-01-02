/**
 * Reads what a person typed, with plain rules and no AI: words, numbers with a
 * unit ("8 W" is "8w"), sizes ("16 x 25" is "16x25"), and the simple facts
 * that are filters rather than words ("in the garage", "more than 5",
 * "bought in December"). Pure: the same words are read in the query and in the
 * index.
 */
export const QUERY_MAX = 300;
const MAX_TERMS = 12;
const STOP_WORDS = new Set('a an and are at be do for have i in is it item items my of on or stuff the thing things to where with'.split(' '));
/** Not "in": "5 in the garage" is not five inches. */
const UNITS = 'w|kw|v|a|ah|mah|wh|k|lm|mm|cm|m|ft|gb|tb|oz|lb|kg|g|ml|l|gal';

export function normalize(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/(\d)\s*[x×]\s*(?=\d)/g, '$1x')
    .replace(new RegExp(`(\\d) (${UNITS})(?![\\p{L}\\p{N}])`, 'gu'), '$1$2');
}

/** Letters and digits, keeping the point of a decimal. */
export function words(text: string): string[] {
  return normalize(text)
    .split(/[^\p{L}\p{N}.]+|(?<!\d)\.|\.(?!\d)/u)
    .filter(Boolean);
}

/** The words to look for: without filler, each once, at most twelve. */
export function terms(text: string): string[] {
  return [...new Set(words(text).filter((word) => !STOP_WORDS.has(word)))].slice(0, MAX_TERMS);
}

/** A code as compared: letters and digits only. */
export const compactCode = (code: string) => normalize(code).replace(/[^\p{L}\p{N}]/gu, '');

export interface NamedPlace {
  kind: 'property' | 'place';
  id: string;
  name: string;
}

export interface Understood {
  kind: 'property' | 'place' | 'quantity' | 'date' | 'seller';
  label: string;
  value: string;
  /** The words of the query it was read from: taking them out removes the filter. */
  text: string;
}

export interface Facts {
  understood: Understood[];
  /** What was not read as a fact, to be searched for. */
  rest: string;
  places?: NamedPlace[];
  quantity?: { op: 'more' | 'less'; than: number };
  /** First day of the month and of the next one, `YYYY-MM-DD`. */
  acquired?: { from: string; before: string };
  /** Sellers named after "from", as the household writes them. */
  sellers?: string[];
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const title = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

/** The thing named after one of these words, longest name first. */
function namedAfter<T extends { name: string }>(query: string, candidates: readonly T[], lead: RegExp): { text: string; found: T[] } | null {
  const named = candidates.map((place) => ({ place, words: ` ${words(place.name).join(' ')} ` }));
  for (const match of query.matchAll(lead)) {
    const following = [...query.slice(match.index + match[0].length).matchAll(/[\p{L}\p{N}]+/gu)];
    for (let count = Math.min(following.length, 6); count > 0; count -= 1) {
      const last = following[count - 1]!;
      const text = query.slice(match.index, match.index + match[0].length + last.index + last[0].length);
      const phrase = ` ${words(text.slice(match[0].length)).join(' ')} `;
      const exact = named.filter((each) => each.words === phrase);
      const found = exact.length ? exact : named.filter((each) => each.words.includes(phrase));
      if (found.length) return { text, found: found.map((each) => each.place) };
    }
  }
  return null;
}

export function readFacts(query: string, places: readonly NamedPlace[], now = new Date(), sellers: readonly string[] = []): Facts {
  const facts: Facts = { understood: [], rest: query.slice(0, QUERY_MAX) };
  const take = (text: string) => {
    facts.rest = facts.rest.replace(text, ' ');
  };

  const amount = /\b(more|less|fewer) than (\d{1,7})\b/i.exec(facts.rest);
  if (amount) {
    const op = amount[1]!.toLowerCase() === 'more' ? 'more' : 'less';
    facts.quantity = { op, than: Number(amount[2]) };
    facts.understood.push({ kind: 'quantity', label: 'Quantity', value: `${op} than ${amount[2]}`, text: amount[0] });
    take(amount[0]);
  }

  const bought = new RegExp(`\\bbought in (${MONTHS.join('|')})(?: (\\d{4}))?\\b`, 'i').exec(facts.rest);
  if (bought) {
    const month = MONTHS.indexOf(bought[1]!.toLowerCase());
    // Without a year: the latest such month that has begun.
    const year = bought[2] ? Number(bought[2]) : now.getUTCFullYear() - (month > now.getUTCMonth() ? 1 : 0);
    const day = (m: number) => new Date(Date.UTC(year, m, 1)).toISOString().slice(0, 10);
    facts.acquired = { from: day(month), before: day(month + 1) };
    facts.understood.push({ kind: 'date', label: 'Bought', value: `${title(MONTHS[month]!)} ${year}`, text: bought[0] });
    take(bought[0]);
  }

  const seller = namedAfter(facts.rest, sellers.map((name) => ({ name })), /(?<![\p{L}\p{N}])from\s+(?:(?:the|my)\s+)?/giu);
  if (seller) {
    facts.sellers = [...new Set(seller.found.map((each) => each.name))];
    facts.understood.push({ kind: 'seller', label: 'Seller', value: facts.sellers.join(', '), text: seller.text });
    take(seller.text);
  }

  // "order NG-20418": the number is looked for, the word before it is not.
  facts.rest = facts.rest.replace(/\b(?:order|invoice)(?: number| no\.?)?\s+(?=[\p{L}-]*\d)/iu, ' ');

  const place = namedAfter(facts.rest, places, /(?<![\p{L}\p{N}])(?:in|at)\s+(?:(?:the|my)\s+)?/giu);
  if (place) {
    const [first] = place.found;
    facts.places = place.found;
    facts.understood.push({
      kind: first!.kind,
      label: first!.kind === 'property' ? 'Property' : 'Place',
      value: [...new Set(place.found.map((each) => each.name))].join(', '),
      text: place.text,
    });
    take(place.text);
  }
  return facts;
}

/** One letter added, left out, changed, or two neighbours swapped. */
export function oneTypoApart(a: string, b: string): boolean {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (a[i] === b[i]) i += 1;
  if (a.length === b.length) {
    return a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
  }
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  return short.slice(i) === long.slice(i + 1);
}
