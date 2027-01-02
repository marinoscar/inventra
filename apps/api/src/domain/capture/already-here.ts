/**
 * "Already here": is what a capture of a place shows something that is recorded
 * there? Pure; the rule is here and nowhere else. It is worked out each time a
 * capture is read and again when something is accepted, and never stored.
 */
import type { BoughtBefore } from './bought-before';
import { OPEN_STATUSES } from './proposal-state';
import type { Match } from './capture.schemas';

export interface Seen {
  id: string;
  status: string;
  productId: string | null;
  /** Its own place; null: the capture's. */
  placeId: string | null;
  match: unknown;
  anotherOfProductId: string | null;
  acceptedProductId?: string | null;
  quantity: number;
}

/** The capture a proposal is in: its rows, and whether photos are still being looked at. */
export interface Seeing {
  rows: readonly Seen[];
  looking: boolean;
}

export interface AlreadyHere {
  productId: string;
  productName: string;
  /** How many are in the place looked in. */
  held: number;
  counted: boolean;
  /** How many the photos show: for something counted, over every row of the capture that shows it there. */
  seen: number;
  /** How many of those are still undecided: what "Add more" adds. */
  toAdd: number;
  /** Why the number is not settled yet, so the count cannot be set. */
  blocked: 'looking' | 'question' | null;
  /** The place looked in: rows with the same product and scope are one number. */
  scopePlaceId: string;
}

/** What one place holds of a product; `placeId` null: no place. */
export interface PlaceHolding {
  placeId: string | null;
  stock: number;
  assets: number;
}

export interface Standing {
  alreadyHere: null | AlreadyHere;
  /** The same product outside this place; 0 when none, or nothing is compared. */
  heldElsewhere: number;
  /** Some of it has no place yet, and that has not been answered. */
  boughtBefore?: BoughtBefore | null;
}

export const NOT_COMPARED: Standing = { alreadyHere: null, heldElsewhere: 0 };

/**
 * The product a proposal is compared as: the one it adds to, when the matcher
 * found it to be a `match` or `likely`. A similar name alone is not enough.
 */
export function knownAs({ productId, match }: Pick<Seen, 'productId' | 'match'>): string | null {
  const found = match as Match | null;
  if (!productId || !found || (found.outcome !== 'match' && found.outcome !== 'likely')) return null;
  return found.candidates.some((candidate) => candidate.productId === productId) ? productId : null;
}

/**
 * The place looked in: the capture's, unless the proposal was sent somewhere
 * outside it. A place inside does not narrow it: the photos were of the whole.
 */
export function scopeOf(capturePlaceId: string, ownPlaceId: string | null, branchOf: (placeId: string) => ReadonlySet<string>): string {
  return ownPlaceId && !branchOf(capturePlaceId).has(ownPlaceId) ? ownPlaceId : capturePlaceId;
}

/**
 * The open rows that are one number with this one: the same product, looked for
 * in the same place. One that the person said is another is its own.
 */
export function sameThing<T extends Seen>(
  rows: readonly T[],
  productId: string,
  capturePlaceId: string,
  scopePlaceId: string,
  branchOf: (placeId: string) => ReadonlySet<string>,
): T[] {
  return rows.filter(
    (row) =>
      (OPEN_STATUSES as readonly string[]).includes(row.status) &&
      knownAs(row) === productId &&
      row.anotherOfProductId !== productId &&
      scopeOf(capturePlaceId, row.placeId, branchOf) === scopePlaceId,
  );
}

export interface ComparedProduct {
  id: string;
  name: string;
  trackedAs: 'stock' | 'asset' | null;
  places: readonly PlaceHolding[];
}

export function standingOf(
  proposal: Seen,
  capturePlaceId: string | null,
  product: ComparedProduct | undefined,
  branchOf: (placeId: string) => ReadonlySet<string>,
  trackAs: 'stock' | 'asset',
  capture: Seeing = { rows: [proposal], looking: false },
): Standing {
  if (!capturePlaceId || !product || !(OPEN_STATUSES as readonly string[]).includes(proposal.status)) return NOT_COMPARED;
  if (knownAs(proposal) !== product.id) return NOT_COMPARED;
  const scopePlaceId = scopeOf(capturePlaceId, proposal.placeId, branchOf);
  const inside = branchOf(scopePlaceId);
  let held = 0;
  let assets = 0;
  let elsewhere = 0;
  for (const holding of product.places) {
    const amount = holding.stock + holding.assets;
    if (holding.placeId && inside.has(holding.placeId)) {
      held += amount;
      assets += holding.assets;
    } else {
      elsewhere += amount;
    }
  }
  const here = held > 0 && proposal.anotherOfProductId !== product.id;
  // A count can only be set on stock: a thing tracked one by one is not a number.
  const counted = trackAs === 'stock' && assets === 0;
  let { quantity: seen, quantity: toAdd } = proposal;
  let blocked: AlreadyHere['blocked'] = null;
  if (here && counted) {
    const open = sameThing(capture.rows, product.id, capturePlaceId, scopePlaceId, branchOf);
    // Added from this capture already: what is held now includes them, and so do the photos.
    const added = capture.rows.filter(
      (row) => row.status === 'accepted' && (row.acceptedProductId ?? row.productId) === product.id && scopeOf(capturePlaceId, row.placeId, branchOf) === scopePlaceId,
    );
    toAdd = total(open);
    seen = round(toAdd + total(added));
    blocked = open.some((row) => row.status === 'needs_answer') ? 'question' : capture.looking ? 'looking' : null;
  }
  return {
    alreadyHere: here
      ? { productId: product.id, productName: product.name, held: round(held), counted, seen, toAdd, blocked, scopePlaceId }
      : null,
    heldElsewhere: round(elsewhere),
  };
}

const total = (rows: readonly Seen[]) => round(rows.reduce((sum, row) => sum + row.quantity, 0));

/** Quantities have three decimals; adding them as numbers must not show more. */
const round = (value: number) => Math.round(value * 1000) / 1000;
