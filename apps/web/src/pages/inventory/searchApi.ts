// `GET /api/search`, over the platform's client.
import type { PlatformApiClient } from '@marinoscar/platform-web/core';

import type { InventoryRow } from './api';

export interface SearchResult
  extends Pick<InventoryRow, 'productId' | 'assetId' | 'name' | 'category' | 'totalQuantity' | 'unit' | 'places' | 'unplacedQuantity' | 'picture'> {
  matchedOn: { field: string; label: string; value: string }[];
  tier: 'exact' | 'related';
}

export interface SearchList {
  items: SearchResult[];
  total: number;
  exactTotal: number;
  page: number;
  totalPages: number;
  pageSize: number;
  /** Facts read from the words and applied as filters; `text` is the words they came from. */
  understood: { kind: string; label: string; value: string; text: string }[];
}

export function search(api: PlatformApiClient, params: URLSearchParams): Promise<SearchList> {
  return api.get<SearchList>(`/search?${params.toString()}`);
}
