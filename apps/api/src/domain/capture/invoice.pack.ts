/**
 * How many a line of a document is. Worked out here from what was read, never
 * taken from the model: the printed text first, then the fields it was asked for.
 * Two readings that both make sense are a question. Pure.
 */
import type { InvoiceLine } from './invoice.schema';

export interface Counted {
  quantity: number;
  /** "sets", "pairs", "bulbs"; null when nothing says. */
  unit: string | null;
  /** Why, when it is not simply what was printed. */
  reason: string | null;
  /** Kept as a detail: the weight of a pack sold by weight. */
  detail: { label: string; value: string } | null;
  question: { text: string; detail: string; options: Array<{ id: string; label: string; values: { quantity: number } }> } | null;
}

const QTY = [/\b(?:QTY|QUANTITY)\s*[:.]?\s*(\d+)\b/i, /\b(\d+)\s*@\s*\$?\d/, /(?:^|\s)[x×]\s?(\d+)\b/i];
const PACK = /\b(\d+)\s*-?\s*(?:PK|PACK|CT|COUNT)\b/i;
const PIECES = /\b(\d+)\s*-?\s*(?:PC|PCS|PIECES?)\b/i;
const WEIGHT = /\b(\d+(?:\.\d+)?)\s*(LBS?|OZ|KG|GAL|ML)\b/i;
/** What is bought by weight or volume. Any other size or weight in a name is part of what the thing is. */
const LOOSE = /\b(SCREWS?|NAILS?|BOLTS?|NUTS|WASHERS?|STAPLES?|BRADS?|TACKS?|RIVETS?|ANCHORS?|SEED|SAND|GRAVEL|SOIL|MULCH|GROUT|MORTAR|CEMENT)\b/i;
const PAIRS = /\b(\d+)\s*-?\s*(?:PR|PAIRS?)\b/i;
const SET = /\b(SET|KIT|BITS?)\b/i;
const WORN = /\b(GLV|GLOVES?|SOCKS?|BOOTS?|SHOES?|PAIRS?)\b/i;

const positive = (value: number | null | undefined) => (value && value > 0 && value <= 100_000 ? value : null);
const found = (text: string, pattern: RegExp) => positive(Number(pattern.exec(text)?.[1]));

export function countOf(line: Pick<InvoiceLine, 'textOnDocument' | 'name' | 'quantity' | 'packCount' | 'packSize' | 'counting' | 'unit'>): Counted {
  const text = line.textOnDocument;
  const printed = QTY.map((pattern) => found(text, pattern)).find((value) => value);
  const bought = printed ?? positive(line.quantity) ?? 1;
  const pack = found(text, PACK);
  const pieces = found(text, PIECES);
  const pairs = found(text, PAIRS);
  const inside = pairs ?? pack ?? pieces ?? positive(line.packCount);
  const plain = (quantity: number, unit: string | null, reason: string | null = null, detail: Counted['detail'] = null): Counted => ({
    quantity,
    unit,
    reason,
    detail,
    question: null,
  });
  const source = (token: RegExp) => {
    const printedAs = token.exec(text)?.[0];
    const many = QTY.map((pattern) => pattern.exec(text)?.[0]?.trim()).find(Boolean);
    return [printedAs, many].filter(Boolean).map((part) => `"${part!.replace(/\s*@.*$/, '')}"`).join(' and ');
  };

  if (pieces && (SET.test(text) || line.counting === 'set')) {
    return plain(bought, 'sets', `${PIECES.exec(text)![0]} is what is in the set, not how many you bought.`);
  }
  const size = WEIGHT.exec(text)?.[0] ?? line.packSize ?? null;
  const loose = LOOSE.test(text) || LOOSE.test(line.name);
  const weight = loose ? (WEIGHT.exec(text)?.[0] ?? (line.counting === 'weight' ? line.packSize : null)) : null;
  if (weight && !pack && !pieces) {
    return plain(bought, 'boxes', `Sold by weight: ${weight} is a detail.`, { label: 'Weight', value: weight });
  }
  if (pairs || WORN.test(text) || line.counting === 'pair') return plain(bought * (inside ?? 1), 'pairs');
  if (!inside || inside === 1) {
    // "MALLET 16OZ" is one mallet: the size is a detail, and "boxes" is not what is counted.
    const sized = !loose && size && WEIGHT.test(size) ? { label: 'Size', value: size } : null;
    return plain(bought, line.counting === 'weight' ? null : line.unit, null, sized);
  }
  // A printed PK or CT beside "set" with no set or kit in the words can be read both ways.
  if (line.counting === 'set' && (!pack || SET.test(text))) return plain(bought, 'sets', `${inside} is what is in the set, not how many you bought.`);

  const packs = `${bought} ${bought === 1 ? 'pack' : 'packs'} of ${inside}`;
  const all = bought * inside;
  // "PC" alone does not say whether the pieces are counted.
  if (line.counting === 'each' && pack) {
    const from = source(PACK);
    return plain(all, line.unit, from ? `${packs}, worked out from ${from}` : packs);
  }
  const unit = line.unit ?? 'pieces';
  // A size the model saw but no PK, CT or PC printed ("500 sheets"): the pack is counted until someone says otherwise.
  const printedPack = Boolean(pack || pieces);
  return {
    quantity: printedPack ? all : bought,
    unit: line.unit,
    reason: packs,
    detail: null,
    question: {
      text: `Count ${unit} or packs?`,
      detail: packs,
      options: [
        { id: 'each', label: `${all} ${unit}`, values: { quantity: all } },
        { id: 'packs', label: `${bought} ${bought === 1 ? 'pack' : 'packs'}`, values: { quantity: bought } },
      ],
    },
  };
}
