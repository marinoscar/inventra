// `/api/search`, over the platform's client.
import type { PlatformApiClient } from '@marinoscar/platform-web/core';

import type { InventoryRow } from '../inventory/api';

export interface SearchResult
  extends Pick<InventoryRow, 'productId' | 'assetId' | 'name' | 'category' | 'totalQuantity' | 'unit' | 'places' | 'unplacedQuantity' | 'picture'> {
  matchedOn: { field: string; label: string; value: string }[];
  tier: 'exact' | 'related';
  /** Why it was found, in words of the item. */
  reasons: string[];
}

/** Whether AI added to the answer; null when it was not asked. */
export type Meaning = 'used' | 'off' | 'limit' | null;

export interface SearchList {
  items: SearchResult[];
  total: number;
  exactTotal: number;
  page: number;
  totalPages: number;
  pageSize: number;
  /** Facts read from the words and applied as filters; `text` is the words they came from. */
  understood: { kind: string; label: string; value: string; text: string }[];
  /** What a sentence asks for, besides its facts. */
  wanted: string | null;
  meaning: Meaning;
}

export type PhotoMatch = SearchResult & { why: string };
export interface PhotoResult {
  meaning: Meaning;
  seen: string | null;
  same: PhotoMatch[];
  similar: PhotoMatch[];
}

export const search = (api: PlatformApiClient, params: URLSearchParams) => api.get<SearchList>(`/search?${params.toString()}`);
export const searchByPhoto = (api: PlatformApiClient, storageObjectId: string, text: string) =>
  api.post<PhotoResult>('/search/photo', { storageObjectId, text });
export const notThisOne = (api: PlatformApiClient, { productId, assetId }: SearchResult) => api.post<void>('/search/reject', { productId, assetId });

/** What AI being off or at its limit means for a search, in one line; null when nothing is missing. */
export const aiNotice = (meaning: Meaning) =>
  meaning === 'off'
    ? 'Search by meaning and picture is off. These are word and fact results.'
    : meaning === 'limit'
      ? 'The AI limit is reached for now. These are word and fact results.'
      : null;
