// Things with no place, and putting them away (`/api/movements/put-away`).
import type { PlatformApiClient } from '@marinoscar/platform-web/core';

import type { PlaceRef } from '../inventory/itemApi';

export interface Waiting {
  lotId: string | null;
  assetId: string | null;
  productId: string;
  name: string;
  categoryId: string | null;
  quantity: number;
  unit: string;
  purchase: { id: string; seller: string | null; purchasedOn: string | null } | null;
  usualPlace: PlaceRef | null;
}

export interface WaitingPage {
  items: Waiting[];
  total: number;
  totalPages: number;
}

/** The most one press puts away. */
export const PUT_AWAY_LIMIT = 200;

export const idOf = (thing: Pick<Waiting, 'lotId' | 'assetId'>) => (thing.lotId ?? thing.assetId)!;

const page = (api: PlatformApiClient, number: number, pageSize: number) =>
  api.get<WaitingPage>(`/movements/put-away?page=${number}&pageSize=${pageSize}`);

/** How many things wait; 0 when it cannot be read. */
export const countWaiting = (api: PlatformApiClient) =>
  page(api, 1, 1)
    .then((found) => found.total ?? 0)
    .catch(() => 0);

/** All of them, page by page, in the server's order. */
export async function listWaiting(api: PlatformApiClient): Promise<Waiting[]> {
  const first = await page(api, 1, 100);
  const items = [...first.items];
  for (let number = 2; number <= first.totalPages; number += 1) items.push(...(await page(api, number, 100)).items);
  return items;
}

const headers = (key: string) => ({ headers: { 'Idempotency-Key': key } });

export const putAway = (api: PlatformApiClient, toPlaceId: string, items: Array<{ lotId?: string; assetId?: string; quantity?: number }>, key: string) =>
  api.post<{ movementIds: string[] }>('/movements/put-away', { toPlaceId, items }, headers(key));

export const undoPutAway = (api: PlatformApiClient, movementIds: string[], key: string) =>
  api.post<{ movementIds: string[] }>('/movements/put-away/undo', { movementIds }, headers(key));
