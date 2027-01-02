/**
 * From what the model read of a document to lines a person reviews, and back to
 * what a screen shows: the header merged from its parts, the person's changes
 * over it, and the checks. Pure.
 */
import { productAttributes } from '../catalog/categories';
import type { NewProposal } from './capture.schemas';
import { countOf } from './invoice.pack';
import type { InvoiceResult } from './invoice.schema';

/** Pages read together, by one job. */
export const PAGES_PER_PART = 3;

export interface PartPlan {
  /** The files of the part: one PDF, or up to three pictures. */
  photoIds: string[];
  /** Of a PDF: the pages, from 1. */
  pageFrom: number | null;
  pageTo: number | null;
}

/** In order: a PDF in parts of a few pages, pictures (`pages: null`) a few together. */
export function partsOf(files: ReadonlyArray<{ photoId: string; pages: number | null }>): PartPlan[] {
  const parts: PartPlan[] = [];
  let pictures: string[] = [];
  const flush = () => {
    if (pictures.length) parts.push({ photoIds: pictures, pageFrom: null, pageTo: null });
    pictures = [];
  };
  for (const { photoId, pages } of files) {
    if (pages === null) {
      pictures.push(photoId);
      if (pictures.length === PAGES_PER_PART) flush();
      continue;
    }
    flush();
    for (let from = 1; from <= pages; from += PAGES_PER_PART) {
      parts.push({ photoIds: [photoId], pageFrom: from, pageTo: Math.min(pages, from + PAGES_PER_PART - 1) });
    }
  }
  flush();
  return parts;
}

export const HEADER_FIELDS = ['seller', 'orderNumber', 'invoiceNumber', 'purchasedOn', 'currency', 'total', 'returnBy'] as const;
export type HeaderField = (typeof HEADER_FIELDS)[number];
export interface Header {
  seller: string | null;
  orderNumber: string | null;
  invoiceNumber: string | null;
  purchasedOn: string | null;
  currency: string | null;
  total: number | null;
  returnBy: string | null;
}
export interface Spot {
  photoId: string;
  page: number;
  box: Box | null;
}
type Box = { x: number; y: number; w: number; h: number };

export interface Extra {
  kind: 'shipping' | 'tax' | 'discount';
  label: string;
  amount: number;
}
export interface PartResult {
  header: Header;
  sources: Array<Spot & { field: HeaderField }>;
  extras: Extra[];
}
/** What a line of a document keeps beside the values of any proposal. */
export interface LineData {
  photoId: string;
  page: number;
  box: Box | null;
  /** As printed. */
  text: string;
  kind: 'item' | 'service' | 'gift_card';
  /** The line's total; it never changes with the count. */
  amount: number | null;
  unit: string | null;
  reason: string | null;
  warrantyUntil: string | null;
  /** The fields that are only likely: "Suggested". */
  likely: string[];
  /** "Is this the one you have?": yes, no, or not answered. */
  same: boolean | null;
}
export interface ReadLine {
  proposal: NewProposal;
  line: LineData;
}
export interface StoredInvoice {
  header?: Partial<Header>;
  /** The place was where the person started from. */
  keepPlace?: boolean;
  /** What an accept of this capture recorded. */
  purchaseId?: string;
}
export interface Recorded {
  purchaseId: string;
  descriptions: string[];
}
export interface OwnedThing {
  assetId: string;
  place: string | null;
}

/** The product a line may be: the matched one, else the likeliest the matcher offers. */
export const candidateOf = (proposal: { productId: string | null; match: unknown }): string | null =>
  proposal.productId ?? (proposal.match as { candidates?: Array<{ productId: string }> } | null)?.candidates?.[0]?.productId ?? null;

export const storedInvoice = (value: unknown): StoredInvoice => (value as StoredInvoice | null) ?? {};

/** Card numbers and phone numbers never reach a field, whatever the model copied. */
export const redact = (text: string): string =>
  text
    .replace(/(?:\*{2,}|x{4,}|•{2,})[\s-]*\d{4}\b/gi, '[removed]')
    .replace(/\b\d(?:[ -]?\d){12,18}\b/g, '[removed]')
    .replace(/(?:\+\d{1,2}[ .-]?)?\(?\b\d{3}\)?[ .-]\d{3}[ .-]\d{4}\b/g, '[removed]');

const cut = (value: string | null | undefined, max: number) => (value ? redact(value).trim().slice(0, max) || null : null);
const cents = (value: number) => Math.round(value * 100) / 100;
const money = (value: number | null) => (value !== null && Number.isFinite(value) && Math.abs(value) < 1e10 ? cents(value) : null);
/** A real calendar day, or nothing. */
const safeDay = (value: string | null) => {
  const time = value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? Date.parse(`${value}T00:00:00Z`) : NaN;
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value ? value : null;
};
const CURRENCIES = new Set(Intl.supportedValuesOf('currency'));
const regionOf = (box: Box | null): Box | null => {
  if (!box) return null;
  const clamp = (n: number) => Math.min(1, Math.max(0, n));
  const x = clamp(box.x);
  const y = clamp(box.y);
  const w = Math.min(1 - x, clamp(box.w));
  const h = Math.min(1 - y, clamp(box.h));
  return w > 0 && h > 0 ? { x, y, w, h } : null;
};

/** The page of the part the model named, as a file and a page of that file. */
function spot(part: PartPlan, page: number): { photoId: string; page: number } {
  const n = Math.max(1, Math.round(page) || 1);
  if (part.pageFrom !== null) return { photoId: part.photoIds[0]!, page: Math.min(part.pageTo!, part.pageFrom + n - 1) };
  return { photoId: part.photoIds[Math.min(n, part.photoIds.length) - 1]!, page: 1 };
}

export function readPart(read: InvoiceResult, part: PartPlan): { result: PartResult; lines: ReadLine[] } {
  const header: Header = {
    seller: cut(read.seller, 200),
    orderNumber: cut(read.orderNumber, 80),
    invoiceNumber: cut(read.invoiceNumber, 80),
    purchasedOn: safeDay(read.purchasedOn),
    currency: read.currency && CURRENCIES.has(read.currency.toUpperCase()) ? read.currency.toUpperCase() : null,
    total: money(read.total),
    returnBy: safeDay(read.returnBy),
  };
  const sources = read.sources.flatMap(({ field, page, box }) =>
    (HEADER_FIELDS as readonly string[]).includes(field) && header[field as HeaderField] !== null
      ? [{ field: field as HeaderField, ...spot(part, page), box: regionOf(box) }]
      : [],
  );
  const extras: Extra[] = [];
  const lines: ReadLine[] = [];
  for (const line of read.lines) {
    if (line.kind === 'shipping' || line.kind === 'tax' || line.kind === 'discount') {
      const amount = money(line.amount);
      if (amount !== null) extras.push({ kind: line.kind, label: cut(line.name, 80) ?? line.kind, amount: line.kind === 'discount' ? -Math.abs(amount) : amount });
      continue;
    }
    const text = cut(line.textOnDocument, 300);
    const name = cut(line.name, 200) ?? cut(text, 200);
    if (!name) continue;
    const counted = countOf(line);
    const where = spot(part, line.page);
    const box = regionOf(line.box);
    const categoryId = line.category;
    let attributes: Record<string, string | number | boolean> = {};
    let category: string | null = null;
    // One value that does not fit its category loses only itself.
    for (const { key, value } of line.attributes) {
      try {
        const fitted = productAttributes(categoryId, { ...attributes, [key]: value.slice(0, 300) });
        attributes = fitted.attributes as typeof attributes;
      } catch {
        // Kept out.
      }
    }
    try {
      productAttributes(categoryId, {});
      category = categoryId;
    } catch {
      category = null;
    }
    const extraDetails = [...line.extraDetails, ...(counted.detail ? [counted.detail] : [])]
      .flatMap(({ label, value }) => (cut(label, 60) && cut(value, 300) ? [{ label: cut(label, 60)!, value: cut(value, 300)! }] : []))
      .filter((each, index, all) => all.findIndex((other) => other.label.toLowerCase() === each.label.toLowerCase()) === index)
      .slice(0, 20);
    const amount = money(line.amount) ?? (line.unitPrice !== null ? money(line.unitPrice * (line.quantity ?? 1)) : null);
    lines.push({
      proposal: {
        photoId: where.photoId,
        box,
        name,
        description: cut(line.description, 2000),
        brand: cut(line.brand, 120),
        model: cut(line.model, 120),
        categoryId: category,
        attributes,
        extraDetails,
        labelText: text,
        quantity: counted.quantity,
        countIsCertain: !counted.question,
        question: counted.question ? { kind: 'choice', ...counted.question } : null,
      },
      line: {
        ...where,
        box,
        text: text ?? name,
        kind: line.kind,
        amount,
        unit: counted.unit,
        reason: counted.reason,
        warrantyUntil: safeDay(line.warrantyUntil),
        likely: line.likely.slice(0, 30),
        same: null,
      },
    });
  }
  return { result: { header, sources, extras }, lines };
}

export const unitPriceOf = (amount: number | null, quantity: number): number | null =>
  amount === null || amount < 0 || quantity <= 0 ? null : cents(amount / quantity);

interface InvoiceRow {
  invoice: unknown;
  groups: ReadonlyArray<{ result: unknown }>;
}
const resultsOf = (row: InvoiceRow) => row.groups.flatMap((group) => (group.result as PartResult | null) ?? []);

/** As read: the first part that has a value gives it; the total is the last one's. */
export function readHeaderOf(row: InvoiceRow): Header {
  const results = resultsOf(row);
  const pick = <K extends HeaderField>(field: K): Header[K] => {
    const values = results.map((result) => result.header[field]).filter((value) => value !== null);
    return ((field === 'total' ? values.at(-1) : values[0]) ?? null) as Header[K];
  };
  return Object.fromEntries(HEADER_FIELDS.map((field) => [field, pick(field)])) as unknown as Header;
}

/** As it stands: the person's changes over what was read. */
export const headerOf = (row: InvoiceRow): Header => ({ ...readHeaderOf(row), ...storedInvoice(row.invoice).header });

export function invoiceView(
  row: InvoiceRow & { proposals: ReadonlyArray<{ line: unknown }> },
  recorded: Recorded | null,
  owned: ReadonlyMap<string, OwnedThing> | undefined,
  today = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10),
) {
  const header = headerOf(row);
  const results = resultsOf(row);
  const extras = results.flatMap((result) => result.extras);
  const amounts = row.proposals.flatMap((proposal) => (proposal.line as LineData | null)?.amount ?? []);
  const sum = cents([...amounts, ...extras.map((each) => each.amount)].reduce((total, each) => total + each, 0));
  // Only a difference is said: nothing to compare is not a mistake.
  const difference = header.total === null || amounts.length === 0 ? null : cents(header.total - sum) || null;
  const edited = Object.keys(storedInvoice(row.invoice).header ?? {});
  return {
    ...header,
    edited,
    sources: results.flatMap((result) => result.sources),
    extras,
    sum,
    difference,
    dateInFuture: header.purchasedOn !== null && header.purchasedOn > today,
    purchaseId: storedInvoice(row.invoice).purchaseId ?? null,
    recorded: recorded && { purchaseId: recorded.purchaseId, lines: recorded.descriptions },
    owned: Object.fromEntries(owned ?? []),
  };
}
