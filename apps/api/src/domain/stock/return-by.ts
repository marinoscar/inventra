/**
 * The last day something can go back. From the document or typed, it is stored
 * on the purchase. With neither, and only when a person said how many days a
 * seller allows, it is worked out from the purchase date and called an
 * estimate. A store's policy is never invented. Pure; dates are `YYYY-MM-DD`.
 */
export type ReturnByBasis = 'document' | 'typed' | 'estimated';
export interface ReturnBy {
  returnBy: string | null;
  returnByBasis: ReturnByBasis | null;
}

const DAY = 86_400_000;
export const addDays = (date: string, days: number): string => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);

export function returnByOf(
  purchase: { returnBy: string | null; returnBySource?: string | null; purchasedOn: string | null },
  sellerDays: number | null | undefined,
): ReturnBy {
  if (purchase.returnBy) return { returnBy: purchase.returnBy, returnByBasis: purchase.returnBySource === 'read' ? 'document' : 'typed' };
  if (purchase.purchasedOn && sellerDays !== null && sellerDays !== undefined) {
    return { returnBy: addDays(purchase.purchasedOn, sellerDays), returnByBasis: 'estimated' };
  }
  return { returnBy: null, returnByBasis: null };
}

export function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** The calendar day it is for the person: a return date ends at their midnight, not the server's. */
export const todayIn = (timeZone = 'UTC', now = new Date()): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);

/** How a seller is compared: trimmed, in lower case. */
export const sellerKey = (seller: string): string => seller.trim().toLowerCase();
