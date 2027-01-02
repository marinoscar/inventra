/**
 * "Already here": is what a capture of a place shows something that is recorded
 * there? Pure; the rule is here and nowhere else. It is worked out each time a
 * capture is read and again when something is accepted, and never stored.
 */
import { OPEN_STATUSES } from './proposal-state';
import type { Match } from './capture.schemas';

export interface Seen {
  status: string;
  productId: string | null;
  /** Its own place; null: the capture's. */
  placeId: string | null;
  match: unknown;
  anotherOfProductId: string | null;
  quantity: number;
}

/** What one place holds of a product; `placeId` null: no place. */
export interface PlaceHolding {
  placeId: string | null;
  stock: number;
  assets: number;
}

export interface Standing {
  alreadyHere: null | { productId: string; productName: string; held: number; counted: boolean; seen: number };
  /** The same product outside this place; 0 when none, or nothing is compared. */
  heldElsewhere: number;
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
): Standing {
  if (!capturePlaceId || !product || !(OPEN_STATUSES as readonly string[]).includes(proposal.status)) return NOT_COMPARED;
  if (knownAs(proposal) !== product.id) return NOT_COMPARED;
  const inside = branchOf(scopeOf(capturePlaceId, proposal.placeId, branchOf));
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
  return {
    alreadyHere: here
      ? {
          productId: product.id,
          productName: product.name,
          held: round(held),
          // A count can only be set on stock: a thing tracked one by one is not a number.
          counted: trackAs === 'stock' && assets === 0,
          seen: proposal.quantity,
        }
      : null,
    heldElsewhere: round(elsewhere),
  };
}

/** Quantities have three decimals; adding them as numbers must not show more. */
const round = (value: number) => Math.round(value * 1000) / 1000;
