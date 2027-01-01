import type { Prisma } from '@prisma/client';

import { fromDate } from '../catalog/catalog.scope';
import type { LotView, PlaceRef } from '../catalog/holdings';

export const LOT_SELECT = {
  id: true,
  productId: true,
  placeId: true,
  quantity: true,
  state: true,
  openedOn: true,
  expiresOn: true,
  acquiredOn: true,
  lastConfirmedAt: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.StockLotSelect;

export type LotRow = Prisma.StockLotGetPayload<{ select: typeof LOT_SELECT }>;

export function lotView(row: LotRow, places: ReadonlyMap<string, PlaceRef>): LotView {
  return {
    ...row,
    quantity: row.quantity.toNumber(),
    openedOn: fromDate(row.openedOn),
    expiresOn: fromDate(row.expiresOn),
    acquiredOn: fromDate(row.acquiredOn),
    place: (row.placeId && places.get(row.placeId)) || null,
  };
}
