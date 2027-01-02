// The purchase routes as the item screens call them, and how their values read.
// The API decides every rule, the return date included.
import type { PlatformApiClient } from '@marinoscar/platform-web/core';

import { dateLabel } from './itemApi';

export interface PurchaseLine {
  id: string;
  description: string | null;
  quantity: number | null;
  unitPrice: number | null;
  warrantyUntil: string | null;
  assetId: string | null;
  lotId: string | null;
  productId: string | null;
}

export interface Purchase {
  id: string;
  seller: string | null;
  orderNumber: string | null;
  invoiceNumber: string | null;
  purchasedOn: string | null;
  currency: string | null;
  total: number | null;
  returnBy: string | null;
  returnByBasis: 'document' | 'typed' | 'estimated' | null;
  returnDays: number | null;
  createdAt: string;
  lines: PurchaseLine[];
  documents: Array<{ evidenceId: string; kind: string; title: string | null }>;
}

export type PurchaseSubject = { productId: string } | { assetId: string };

export const listPurchases = (api: PlatformApiClient, subject: PurchaseSubject) =>
  api.get<{ items: Purchase[] }>(`/purchases?${new URLSearchParams({ ...subject, pageSize: '100' }).toString()}`);
export const listSellers = (api: PlatformApiClient) => api.get<{ items: Array<{ name: string }> }>('/purchases/sellers');
export const createPurchase = (api: PlatformApiClient, body: object) => api.post<Purchase>('/purchases', body);
export const updatePurchase = (api: PlatformApiClient, id: string, body: object) => api.patch<Purchase>(`/purchases/${encodeURIComponent(id)}`, body);
export const addPurchaseLines = (api: PlatformApiClient, id: string, body: object) => api.post<Purchase>(`/purchases/${encodeURIComponent(id)}/lines`, body);
export const deletePurchase = (api: PlatformApiClient, id: string) => api.delete(`/purchases/${encodeURIComponent(id)}`);

/** The lines of a purchase that are about this record. */
export const linesOf = (purchase: Purchase, subject: PurchaseSubject): PurchaseLine[] =>
  purchase.lines.filter((line) => ('assetId' in subject ? line.assetId === subject.assetId : line.productId === subject.productId));

export function money(value: number, currency: string | null): string {
  if (!currency) return value.toFixed(2);
  return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(value);
}

/** What was paid for these lines; else the purchase's total, when it is all there is to it. */
export function paid(purchase: Purchase, lines: PurchaseLine[]): string | null {
  const priced = lines.filter((line) => line.unitPrice !== null);
  if (priced.length) return money(priced.reduce((sum, line) => sum + line.unitPrice! * (line.quantity ?? 1), 0), purchase.currency);
  return purchase.total !== null && purchase.lines.length <= 1 ? money(purchase.total, purchase.currency) : null;
}

/** Whole days from today, where the person is, to `date`. */
export function daysUntil(date: string, now = new Date()): number {
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((Date.parse(`${date}T00:00:00Z`) - today) / 86_400_000);
}

/** "Jan 30", with the year when it is not this one. */
export function shortDay(date: string, now = new Date()): string {
  const label = dateLabel(date);
  return date.startsWith(String(now.getFullYear())) ? label.replace(/, \d{4}$/, '') : label;
}

export function returnWords(purchase: Purchase, now = new Date()): { title: string; detail: string; open: boolean } | null {
  const { returnBy, returnByBasis, returnDays, seller } = purchase;
  if (!returnBy) return null;
  const days = daysUntil(returnBy, now);
  const estimated = returnByBasis === 'estimated';
  const why = estimated ? `. Estimated from ${returnDays} days at ${seller}` : '';
  if (days < 0) return { open: false, title: estimated ? 'The return date has probably passed' : 'The return date has passed', detail: `Until ${shortDay(returnBy, now)}${why}` };
  const left = days === 0 ? 'today is the last day' : `${days} ${days === 1 ? 'day' : 'days'} left`;
  return {
    open: true,
    title: estimated ? 'You can probably still return it' : 'You can still return it',
    detail: `Until ${shortDay(returnBy, now)}, ${left}${why}`,
  };
}
