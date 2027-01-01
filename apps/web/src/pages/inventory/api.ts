// The inventory's calls to the API, over the platform's client.
import type { PlatformApiClient } from '@marinoscar/platform-web/core';

import type { PictureData } from '../../pictures/api';

export interface InventoryPlace {
  id: string;
  /** The property's name, then the names from its top place down to this one. */
  path: string[];
  quantity: number;
}

/** One product's stock, or one asset. */
export interface InventoryRow {
  productId: string;
  assetId: string | null;
  name: string;
  category: string | null;
  kind: 'asset' | 'stock';
  totalQuantity: number;
  unit: string;
  low: boolean;
  places: InventoryPlace[];
  /** How much of `totalQuantity` has no place. */
  unplacedQuantity: number;
  nextExpiry: string | null;
  lastConfirmedAt: string | null;
  /** The main picture. */
  picture?: PictureData | null;
}

export interface InventoryList {
  items: InventoryRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

/** `params` are the query parameters of `GET /api/inventory`. */
export function listInventory(api: PlatformApiClient, params: URLSearchParams): Promise<InventoryList> {
  const query = params.toString();
  return api.get<InventoryList>(query ? `/inventory?${query}` : '/inventory');
}
