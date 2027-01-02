/**
 * From what was read of a file to what a person is offered: empty fields to
 * fill, and questions where the file disagrees. Worked out against the item as
 * it is now, every time. Pure.
 */
import { CATEGORIES } from '@app/shared';

import { productAttributes } from '../catalog/categories';
import type { FactSource } from '../catalog/facts.rules';
import type { CompletionResult } from './completion.schema';
import { redact } from './invoice.map';

export interface Known {
  value: string | number | boolean | null;
  source?: FactSource;
}

export interface Detail {
  /** What accepting it writes; one row of the screen may write two. */
  keys: string[];
  label: string;
  value: string;
  /** Set when the item says something else: the person is asked. */
  question: { title: string; text: string; take: string; keep: string } | null;
  evidenceId: string;
  page: number;
  /** "Invoice", "Label photo". */
  from: string;
}

export interface Offered {
  key: string;
  value: string | number | boolean;
  /** How it is recorded: printed is `read`. */
  source: 'read' | 'inferred';
  evidenceId: string;
  page: number;
}

const LABELS: Record<string, string> = {
  brand: 'Brand',
  model: 'Model',
  description: 'Description',
  serialNumber: 'Serial number',
  'purchase.seller': 'Bought at',
  'purchase.purchasedOn': 'Bought on',
  'purchase.orderNumber': 'Order number',
  'purchase.invoiceNumber': 'Invoice number',
  'purchase.currency': 'Currency',
  'purchase.total': 'Total paid',
  'purchase.returnBy': 'Return by',
  'line.unitPrice': 'Price',
  'line.warrantyUntil': 'Warranty until',
};
const LIMITS: Record<string, number> = { brand: 120, model: 120, description: 2000, serialNumber: 120, 'purchase.seller': 200, 'purchase.orderNumber': 80, 'purchase.invoiceNumber': 80 };
const DATES = new Set(['purchase.purchasedOn', 'purchase.returnBy', 'line.warrantyUntil']);
const MONEY = new Set(['purchase.total', 'line.unitPrice']);

const day = (value: string) => new Date(`${value}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const isDay = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(`${value}T00:00:00Z`).toISOString().startsWith(value);

const attributeOf = (categoryId: string | null, key: string) =>
  CATEGORIES.find((category) => category.id === categoryId)?.attributes.find((each) => `attributes.${each.key}` === key);

export const labelOf = (categoryId: string | null, key: string): string =>
  LABELS[key] ?? attributeOf(categoryId, key)?.label ?? key.slice(key.indexOf(':') + 1);

/** The value as it is stored, or nothing when it does not fit its field. */
export function fitted(categoryId: string | null, key: string, raw: unknown): string | number | boolean | null {
  if (raw === null || raw === undefined) return null;
  const text = redact(String(raw)).trim();
  if (!text) return null;
  if (MONEY.has(key)) {
    const amount = Number(text);
    return Number.isFinite(amount) && amount >= 0 && amount < 1e10 ? Math.round(amount * 100) / 100 : null;
  }
  if (DATES.has(key)) return isDay(text) ? text : null;
  if (key === 'purchase.currency') return /^[A-Za-z]{3}$/.test(text) ? text.toUpperCase() : null;
  if (key.startsWith('attributes.')) {
    const name = key.slice('attributes.'.length);
    try {
      const typed = attributeOf(categoryId, key)?.type === 'number' ? Number(text) : attributeOf(categoryId, key)?.type === 'boolean' ? /^(true|yes)$/i.test(text) : text.slice(0, 300);
      return (productAttributes(categoryId, { [name]: typed }).attributes as Record<string, string | number | boolean>)[name] ?? null;
    } catch {
      return null;
    }
  }
  if (key.startsWith('extra:')) return key.length > 6 && key.length <= 66 ? text.slice(0, 300) : null;
  return LIMITS[key] ? text.slice(0, LIMITS[key]) : null;
}

export function shown(categoryId: string | null, key: string, value: string | number | boolean, currency = 'USD'): string {
  if (DATES.has(key)) return day(String(value));
  if (MONEY.has(key)) return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(Number(value));
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  const unit = attributeOf(categoryId, key)?.unit;
  return unit ? `${value} ${unit}` : String(value);
}

const same = (a: string | number | boolean, b: string | number | boolean) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

/** Every value read, as the key it would be written to. */
function valuesOf(result: CompletionResult) {
  const values = result.values.map(({ field, value, printed, file, page }) => ({ key: field, value: value as unknown, printed, file, page }));
  const { purchase } = result;
  if (purchase) {
    const { file, page } = purchase;
    for (const name of ['seller', 'purchasedOn', 'unitPrice', 'orderNumber', 'invoiceNumber', 'currency', 'total', 'returnBy', 'warrantyUntil'] as const) {
      const key = name === 'unitPrice' || name === 'warrantyUntil' ? `line.${name}` : `purchase.${name}`;
      values.push({ key, value: purchase[name], printed: true, file, page });
    }
  }
  return values;
}

export function offer(input: {
  result: CompletionResult;
  categoryId: string | null;
  known: ReadonlyMap<string, Known>;
  files: ReadonlyArray<{ evidenceId: string; pdf: boolean }>;
  kept: readonly string[];
  /** There is a lot or a thing a purchase can be recorded for. */
  canBuy: boolean;
}): { details: Detail[]; offered: Map<string, Offered> } {
  const { result, categoryId, known, files, kept, canBuy } = input;
  const offered = new Map<string, Offered>();
  const details: Detail[] = [];
  const currency = fitted(categoryId, 'purchase.currency', result.purchase?.currency) as string | null;
  const kind = { invoice: 'Invoice', warranty: 'Warranty', manual: 'Manual', item: 'Label photo', other: 'Document' }[result.documentKind];

  for (const read of valuesOf(result)) {
    const purchase = read.key.startsWith('purchase.') || read.key.startsWith('line.');
    if (offered.has(read.key) || kept.includes(read.key) || (purchase && !canBuy)) continue;
    const value = fitted(categoryId, read.key, read.value);
    if (value === null) continue;
    const file = files[Math.min(Math.max(1, Math.round(read.file) || 1), files.length) - 1];
    if (!file) continue;
    // Only a currency beside an amount is news.
    if (read.key === 'purchase.currency' && !offered.has('line.unitPrice') && !result.purchase?.total) continue;
    const now = known.get(read.key);
    const current = now?.value ?? null;
    if (current !== null && same(current, value)) continue;
    const source = read.printed ? 'read' : 'inferred';
    // A guess never questions what somebody said, read or saw.
    if (current !== null && source === 'inferred' && now?.source !== 'inferred') continue;
    const page = Math.max(1, Math.round(read.page) || 1);
    offered.set(read.key, { key: read.key, value, source, evidenceId: file.evidenceId, page });
    const label = labelOf(categoryId, read.key);
    const text = shown(categoryId, read.key, value, currency ?? 'USD');
    let question: Detail['question'] = null;
    if (current !== null) {
      const was = shown(categoryId, read.key, current, currency ?? 'USD');
      const said = now?.source === 'stated' ? `You said ${was}` : `It says ${was} now`;
      const where = result.documentKind === 'item' ? 'label' : 'document';
      question = { title: `Which ${label.toLowerCase()} is right?`, text: `${said}. The ${where} says ${text}.`, take: `${text}, as on the ${where}`, keep: `Keep ${was}` };
    }
    details.push({ keys: [read.key], label, value: text, question, evidenceId: file.evidenceId, page, from: file.pdf || result.documentKind === 'invoice' ? `${kind}, page ${page}` : kind });
  }
  merge(details, 'purchase.seller', 'purchase.purchasedOn', 'Bought at', (a, b) => `${a}, ${b}`);
  merge(details, 'purchase.orderNumber', 'purchase.invoiceNumber', 'Order and invoice', (a, b) => `${a}, ${b}`);
  return { details: details.filter((detail) => detail.keys[0] !== 'purchase.currency'), offered };
}

/** Two new values shown as one row. */
function merge(details: Detail[], first: string, second: string, label: string, join: (a: string, b: string) => string) {
  const a = details.find((each) => each.keys[0] === first && !each.question);
  const index = details.findIndex((each) => each.keys[0] === second && !each.question);
  if (!a || index < 0) return;
  a.keys.push(second);
  a.label = label;
  a.value = join(a.value, details[index]!.value);
  details.splice(index, 1);
}
