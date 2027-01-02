// What "Add things, by hand" just added, carried back to the place it was added
// from, and how it is taken back. No new command: every step is one the API has.
import type { PlatformApiClient } from '@marinoscar/platform-web/core';

import { getProduct, setAssetArchived, setProductArchived, type ItemCreated } from './itemApi';
import { listMovements, undoMovement } from './movementApi';

export interface Added extends ItemCreated {
  name: string;
  /** Where it went; null: it was added with no place. */
  placeName: string | null;
  /** The page the message is for. */
  pageId: string;
  /** This added the item itself, not more of one already here. */
  newItem: boolean;
}

let pending: Added | null = null;

export function leaveAdded(added: Added): void {
  pending = added;
}

/** What is waiting for this page. Read it while rendering, then `clearAdded` in an effect. */
export const peekAdded = (pageId: string): Added | null => (pending?.pageId === pageId ? pending : null);

export function clearAdded(): void {
  pending = null;
}

/**
 * Something counted: the entry that received it is undone. One thing you track
 * has no such entry, so it is archived. An item made by this add, with nothing
 * else in it by now, is archived too, as undoing a capture does. Safe to try
 * again with the same key.
 */
export async function undoAdded(api: PlatformApiClient, added: Added, key: string): Promise<void> {
  const { productId, lotId, assetId, newItem } = added;
  if (lotId) {
    const { items } = await listMovements(api, { productId });
    const received = items.find((each) => each.kind === 'receive' && !each.undoesId && each.lines.some((line) => line.lotId === lotId));
    if (!received) throw new Error('The entry that added this was not found');
    if (!received.undoneById) await undoMovement(api, received.id, key);
  } else if (assetId) {
    await setAssetArchived(api, assetId, true);
  }
  if (!newItem) return;
  const product = await getProduct(api, productId);
  if (product.totalQuantity > 0 || product.assets.some((asset) => !asset.archivedAt)) return;
  await setProductArchived(api, productId, true);
}
