// How many a line is: every row of the table in #60, and two readings that ask.
import { countOf } from '../../src/domain/capture/invoice.pack';

const line = (textOnDocument: string, changes: Partial<Parameters<typeof countOf>[0]> = {}) => ({
  textOnDocument,
  name: 'Invented thing',
  quantity: null,
  packCount: null,
  packSize: null,
  counting: 'each' as const,
  unit: 'pieces',
  ...changes,
});

it.each([
  ['LED A19 E26 4PK QTY 2 @ 9.00', { unit: 'bulbs' }, 8, 'bulbs', '2 packs of 4'],
  ['HLDN BIT 21PC', { counting: 'set' as const }, 1, 'sets', 'what is in the set'],
  ['WRK GLV LTHR LG QTY 3', { counting: 'pair' as const }, 3, 'pairs', null],
  ['AA BATT 24CT', { unit: 'batteries' }, 24, 'batteries', '1 pack of 24'],
  ['SCREWS 1LB', { counting: 'weight' as const }, 1, 'boxes', 'Sold by weight'],
])('%s', (text, changes, quantity, unit, reason) => {
  const counted = countOf(line(text, changes));
  expect(counted).toMatchObject({ quantity, unit, question: null });
  if (reason) expect(counted.reason).toContain(reason);
  else expect(counted.reason).toBeNull();
});

it.each(['MALLET 16OZ', 'WOOD GLUE 8OZ', 'HAMMER 2 LB'])('does not sell %s by weight', (text) => {
  const counted = countOf(line(text, { name: text, counting: 'weight', unit: null }));
  expect(counted).toMatchObject({ quantity: 1, unit: null, reason: null, question: null, detail: { label: 'Size' } });
});

it('keeps the weight as a detail', () => {
  expect(countOf(line('SCREWS 1LB', { counting: 'weight' })).detail).toEqual({ label: 'Weight', value: '1LB' });
});

it.each([
  ['GARDEN TAGS 50PC', 'pieces', 50],
  ['LED 4PK', 'bulbs', 4],
])('asks when two readings make sense: %s', (text, unit, all) => {
  const { question } = countOf(line(text, { counting: 'unsure', unit }));
  expect(question).toMatchObject({ text: `Count ${unit} or packs?`, options: [{ values: { quantity: all } }, { values: { quantity: 1 } }] });
});

it('never takes the count from the model alone', () => {
  expect(countOf(line('LED 4PK QTY 2', { quantity: 5, packCount: 6, unit: 'bulbs' })).quantity).toBe(8);
});

it('counts the pack, and asks, when no pack size is printed as one', () => {
  expect(countOf(line('Printer paper, 500 sheets', { counting: 'each', packCount: 500, unit: 'sheets' }))).toMatchObject({ quantity: 1, question: { text: 'Count sheets or packs?' } });
});
