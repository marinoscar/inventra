/**
 * "Bought before": does a proposal show something that is recorded with no
 * place yet? Then it is asked before anything is added, so it is never counted
 * twice. Pure; the rule is here and nowhere else. Worked out on each read and
 * again on accept, never stored.
 */
import type { Waiting } from '../stock/put-away.service';

export interface BoughtFrom {
  /** Null: what no purchase names. */
  purchaseId: string | null;
  seller: string | null;
  purchasedOn: string | null;
  quantity: number;
}

export interface BoughtBefore {
  /** How many have no place. */
  waiting: number;
  /** How many of those "yes" puts here. */
  move: number;
  /** How many the photos show beyond that: "yes" adds them. */
  add: number;
  /** Where they came from, the newest purchase first. */
  purchases: BoughtFrom[];
}

/** Quantities have three decimals; adding them as numbers must not show more. */
const round = (value: number) => Math.round(value * 1000) / 1000;

/** `waiting`: this product's things with no place, in `PutAwayService.waiting` order. */
export function boughtBefore(quantity: number, waiting: readonly Waiting[]): BoughtBefore | null {
  const total = round(waiting.reduce((sum, each) => sum + each.quantity, 0));
  if (total <= 0 || quantity <= 0) return null;
  const from = new Map<string, BoughtFrom>();
  for (const { purchase, quantity: amount } of waiting) {
    const key = purchase?.id ?? '';
    const known = from.get(key) ?? { purchaseId: purchase?.id ?? null, seller: purchase?.seller ?? null, purchasedOn: purchase?.purchasedOn ?? null, quantity: 0 };
    from.set(key, { ...known, quantity: round(known.quantity + amount) });
  }
  const move = Math.min(quantity, total);
  return { waiting: total, move, add: round(quantity - move), purchases: [...from.values()] };
}

/**
 * Which things "yes" moves, and how much of each: the chosen purchase first,
 * then the newest. A thing tracked one by one is all or nothing.
 */
export function chooseWaiting(quantity: number, waiting: readonly Waiting[], purchaseId?: string | null) {
  const chosen = (each: Waiting) => Number(purchaseId !== undefined && (each.purchase?.id ?? null) === purchaseId);
  const picked: Array<{ thing: Waiting; amount: number }> = [];
  let left = quantity;
  for (const thing of [...waiting].sort((a, b) => chosen(b) - chosen(a))) {
    const amount = round(Math.min(left, thing.quantity));
    if (amount <= 0 || (thing.assetId && amount < 1)) continue;
    picked.push({ thing, amount });
    left = round(left - amount);
  }
  return picked;
}
