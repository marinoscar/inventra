// The matching rules, without a database. Every record is invented.
import {
  codesOf,
  isMatchQuestion,
  matchQuestion,
  matchThing,
  proposedProduct,
  similarity,
  thingKey,
  type MatchCandidate,
  type MatchSubject,
} from '../../src/domain/capture/matcher';
import { matchSchema, questionSchema } from '../../src/domain/capture/capture.schemas';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const product = (n: number, over: Partial<MatchCandidate> & { name: string }): MatchCandidate => ({ id: uuid(n), ...over });
const bulb = (n: number, name: string, attributes: Record<string, string | number>) =>
  product(n, { name, categoryId: 'lighting', attributes });

const seen: MatchSubject = { name: 'LED light bulb', categoryId: 'lighting', attributes: { base: 'E26', power: 9, color: 'warm_white' } };

interface Case {
  title: string;
  subject: MatchSubject;
  candidates: MatchCandidate[];
  rejected?: number[];
  outcome: 'match' | 'likely' | 'possible' | 'none';
  rule: 'barcode' | 'model' | 'attributes' | 'name' | null;
  /** The candidates' numbers, in order. */
  found: number[];
  product?: number;
  reason?: string;
}

const drill = product(1, { name: 'Cordless drill', brand: 'Invented Tools', model: 'XR-200' });

const cases: Case[] = [
  {
    title: 'the same barcode matches, whatever the name',
    subject: { name: 'Something', labelText: 'INVENTED 0 12345 67890 5' },
    candidates: [product(1, { name: 'Tomato sauce', codes: ['012345678905'] })],
    outcome: 'match', rule: 'barcode', found: [1], product: 1, reason: 'Same barcode',
  },
  {
    title: 'a UPC-A code is the EAN-13 with a zero in front',
    subject: { name: 'Sauce', extraDetails: [{ label: 'Barcode', value: '0012345678905' }] },
    candidates: [product(1, { name: 'Tomato sauce', codes: ['012345678905'] })],
    outcome: 'match', rule: 'barcode', found: [1], product: 1,
  },
  {
    title: 'the same brand and model number match, ignoring case, spaces and dashes',
    subject: { name: 'Drill', brand: 'invented-tools', model: 'xr 200' },
    candidates: [drill],
    outcome: 'match', rule: 'model', found: [1], product: 1, reason: 'Same brand and model number',
  },
  {
    title: 'a model number without the brand is not enough',
    subject: { name: 'Sander', model: 'XR-200' },
    candidates: [drill],
    outcome: 'none', rule: null, found: [],
  },
  {
    title: 'same category and attributes and a similar name are likely, with the reason',
    subject: seen,
    candidates: [bulb(1, 'LED bulb', { base: 'E26', power: 9, color: 'warm_white' })],
    outcome: 'likely', rule: 'attributes', found: [1], product: 1, reason: 'Same base, power and color',
  },
  {
    title: 'two likely are a choice, not a guess',
    subject: seen,
    candidates: [bulb(1, 'LED bulb', { base: 'E26' }), bulb(2, 'Light bulb', { power: 9 })],
    outcome: 'likely', rule: 'attributes', found: [1, 2],
  },
  {
    title: 'two products of one model are a choice too',
    subject: { name: 'Drill', brand: 'Invented Tools', model: 'XR-200' },
    candidates: [drill, product(2, { name: 'Drill spare', brand: 'Invented Tools', model: 'XR200' })],
    outcome: 'likely', rule: 'model', found: [1, 2],
  },
  {
    title: 'a similar name alone is only possible, however alike',
    subject: { name: 'Claw hammer' },
    candidates: [product(1, { name: 'Claw hammer' })],
    outcome: 'possible', rule: 'name', found: [1], reason: 'Similar name',
  },
  {
    title: 'another name people use counts as the name',
    subject: { name: 'Adjustable wrench' },
    candidates: [product(1, { name: 'Spanner', alsoCalled: ['adjustable wrench'] })],
    outcome: 'possible', rule: 'name', found: [1],
  },
  {
    title: 'a conflicting attribute rules a candidate out, whatever the name',
    subject: seen,
    candidates: [bulb(1, 'LED light bulb', { base: 'E12', power: 9 })],
    outcome: 'none', rule: null, found: [],
  },
  {
    title: 'different numbers in the names are different things',
    subject: { name: 'M4 wood screws' },
    candidates: [product(1, { name: 'M6 wood screws' })],
    outcome: 'none', rule: null, found: [],
  },
  {
    title: 'an unrelated thing is none',
    subject: { name: 'AA batteries' },
    candidates: [product(1, { name: 'AAA batteries' })],
    outcome: 'none', rule: null, found: [],
  },
  {
    title: 'a rejected pair is not offered again',
    subject: { name: 'Drill', brand: 'Invented Tools', model: 'XR-200' },
    candidates: [drill],
    rejected: [1],
    outcome: 'none', rule: null, found: [],
  },
  {
    title: 'an archived product is not offered',
    subject: { name: 'Drill', brand: 'Invented Tools', model: 'XR-200' },
    candidates: [{ ...drill, archived: true }],
    outcome: 'none', rule: null, found: [],
  },
];

describe('matching', () => {
  it.each(cases)('$title', ({ subject, candidates, rejected = [], outcome, rule, found, product: chosen, reason }) => {
    const match = matchThing(subject, candidates, new Set(rejected.map(uuid)));
    matchSchema.parse(match);
    expect([match.outcome, match.rule, match.candidates.map((each) => each.productId)]).toEqual([outcome, rule, found.map(uuid)]);
    expect(proposedProduct(match)).toBe(chosen ? uuid(chosen) : null);
    if (reason) expect(match.reason).toBe(reason);
    // Every match shows why.
    if (match.outcome !== 'none') expect(match.candidates.every((each) => each.reason)).toBe(true);
  });

  it('asks with at most three choices, and only when several are likely', () => {
    const many = matchThing(seen, [1, 2, 3, 4].map((n) => bulb(n, 'LED bulb', { base: 'E26' })));
    const question = matchQuestion(many)!;
    questionSchema.parse(question);
    expect(question.options.map((option) => option.values.productId)).toEqual([1, 2, 3].map(uuid));
    expect(isMatchQuestion(question)).toBe(true);
    expect(matchQuestion(matchThing(seen, [bulb(1, 'LED bulb', { base: 'E26' })]))).toBeNull();
    expect(isMatchQuestion(null)).toBe(false);
  });

  it('never makes a match out of a name', () => {
    const match = matchThing(seen, [product(1, { ...seen, name: seen.name })]);
    expect(match.outcome).not.toBe('match');
    expect(similarity(seen, seen)).toBe(1);
  });

  it('reads only whole codes, and remembers a thing by what it is', () => {
    expect([...codesOf({ labelText: '120 V 60 Hz, 1234567' })]).toEqual([]);
    expect(thingKey({ name: 'Wood screws', categoryId: 'hardware' })).toBe(thingKey({ name: 'screw, wood', categoryId: 'hardware' }));
    expect(thingKey({ name: 'Wood screws' })).not.toBe(thingKey({ name: 'Wall screws' }));
  });
});

describe('matching many things', () => {
  it('compares 40 proposals with 1000 products in well under a transaction', () => {
    const candidates = Array.from({ length: 1000 }, (_, index) => ({
      id: `p${index}`,
      name: `Invented steel shelf bracket ${index}`,
      alsoCalled: ['wall support', 'angle bracket', 'shelf holder'],
    }));
    const started = performance.now();
    for (let index = 0; index < 40; index += 1) {
      matchThing({ name: `Invented brass picture hook ${index}`, alsoCalled: ['picture hanger', 'wall hook'] }, candidates);
    }
    expect(performance.now() - started).toBeLessThan(2000);
  });
});
