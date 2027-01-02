import { compactCode, oneTypoApart, QUERY_MAX, readFacts, terms, type NamedPlace } from '../../src/domain/search/query-parse';
import { searchQuerySchema } from '../../src/domain/search/search.schemas';

const places: NamedPlace[] = [
  { kind: 'property', id: 'p1', name: 'Lake cabin' },
  { kind: 'place', id: 'g', name: 'Garage' },
  { kind: 'place', id: 'u', name: 'Utility room' },
];
const now = new Date('2027-01-02T12:00:00Z');

describe('reading a query', () => {
  it('joins a number with its unit, and a size', () => {
    expect(terms('8 W bulb')).toEqual(['8w', 'bulb']);
    expect(terms('Filter 16 x 25 × 1')).toEqual(['filter', '16x25x1']);
    expect(terms('2.5 mm wire.')).toEqual(['2.5mm', 'wire']);
    expect(terms('5 in the garage')).toEqual(['5', 'garage']);
  });

  it('drops quotes, symbols, filler and repeats, and reads nothing from nothing', () => {
    expect(terms(`"E26" & the (bulb) | bulb's !:*`)).toEqual(['e26', 'bulb', 's']);
    expect(terms('   ')).toEqual([]);
    expect(terms('?!&|:*()\'"\\')).toEqual([]);
    expect(compactCode('HD-18 / b')).toBe('hd18b');
  });

  it('refuses more than 300 characters and caps the words', () => {
    expect(searchQuerySchema.safeParse({ q: 'a'.repeat(QUERY_MAX) }).success).toBe(true);
    expect(searchQuerySchema.safeParse({ q: 'a'.repeat(QUERY_MAX + 1) }).success).toBe(false);
    expect(terms(Array.from({ length: 40 }, (_, i) => `w${i}`).join(' '))).toHaveLength(12);
  });

  it('reads facts as filters and leaves the other words', () => {
    const read = readFacts('AA batteries in the garage, more than 5, bought in December', places, now);
    expect(terms(read.rest)).toEqual(['aa', 'batteries']);
    expect(read.quantity).toEqual({ op: 'more', than: 5 });
    expect(read.acquired).toEqual({ from: '2026-12-01', before: '2027-01-01' });
    expect(read.understood.map((each) => [each.kind, each.value, each.text])).toEqual([
      ['quantity', 'more than 5', 'more than 5'],
      ['date', 'December 2026', 'bought in December'],
      ['place', 'Garage', 'in the garage'],
    ]);
  });

  it('finds a place or property by its name or a word of it, and otherwise keeps the words', () => {
    expect(readFacts('lamp at the cabin', places, now).places).toEqual([places[0]]);
    expect(readFacts('soap in utility room with e26', places, now).understood[0]!.text).toBe('in utility room');
    const none = readFacts('paint in blue', places, now);
    expect(none.places).toBeUndefined();
    expect(terms(none.rest)).toEqual(['paint', 'blue']);
  });

  it('knows one typing mistake from two', () => {
    for (const [a, b] of [['blub', 'bulb'], ['bulb', 'bulbs'], ['drll', 'drill'], ['hammar', 'hammer']]) expect(oneTypoApart(a!, b!)).toBe(true);
    for (const [a, b] of [['bulb', 'bulb'], ['blub', 'bolt'], ['drl', 'drill']]) expect(oneTypoApart(a!, b!)).toBe(false);
  });
});
