import { Injectable } from '@nestjs/common';
import type { Principal } from '@marinoscar/platform-api/core';
import type { Prisma } from '@prisma/client';

import { PrismaService } from '../../prisma/prisma.service';
import { fromDate, inHousehold } from '../catalog/catalog.scope';
import type { PlaceRef } from '../catalog/holdings';
import { PlacesService } from '../places/places.service';
import type { PutAwayQuery } from './movements.schemas';

export interface WaitingPurchase {
  id: string;
  seller: string | null;
  purchasedOn: string | null;
}

/** One thing with no place: a lot (or the part of it there) or one asset. */
export interface Waiting {
  lotId: string | null;
  assetId: string | null;
  productId: string;
  name: string;
  categoryId: string | null;
  quantity: number;
  unit: string;
  /** Null: added by hand, from photos, or otherwise without a purchase. */
  purchase: WaitingPurchase | null;
}

export interface WaitingItem extends Waiting {
  /** Where most of the others of the same thing are kept, as a hint. */
  usualPlace: PlaceRef | null;
}

const PURCHASE_LINE = {
  select: { purchase: { select: { id: true, seller: true, purchasedOn: true, createdAt: true } } },
  orderBy: [{ purchase: { purchasedOn: { sort: 'desc', nulls: 'last' } } }, { purchase: { createdAt: 'desc' } }],
  take: 1,
} satisfies Prisma.PurchaseLineFindManyArgs;

type Line = { purchase: { id: string; seller: string | null; purchasedOn: Date | null; createdAt: Date } };
type Dated = Waiting & { boughtAt: string; addedAt: number };

const purchaseOf = (lines: Line[]) => {
  const purchase = lines[0]?.purchase;
  return {
    purchase: purchase ? { id: purchase.id, seller: purchase.seller, purchasedOn: fromDate(purchase.purchasedOn) } : null,
    // Newest purchase first; one without a date counts from when it was recorded.
    boughtAt: purchase ? (fromDate(purchase.purchasedOn) ?? purchase.createdAt.toISOString().slice(0, 10)) : '',
  };
};

/** What the household has with no place, and where it came from. Reads only. */
@Injectable()
export class PutAwayService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly places: PlacesService,
  ) {}

  async list(principal: Principal, { page, pageSize }: PutAwayQuery) {
    return inHousehold(this.prisma, principal, async (tx) => {
      const all = await this.waiting(tx);
      const items = all.slice((page - 1) * pageSize, page * pageSize);
      const usual = await this.usualPlaces(tx, [...new Set(items.map((item) => item.productId))]);
      return {
        items: items.map((item): WaitingItem => ({ ...item, usualPlace: usual.get(item.productId) ?? null })),
        total: all.length,
        page,
        pageSize,
        totalPages: Math.ceil(all.length / pageSize),
      };
    });
  }

  /**
   * Everything with no place, or that of these products: by purchase, the
   * newest first, then what no purchase names.
   */
  async waiting(tx: Prisma.TransactionClient, productIds?: readonly string[]): Promise<Waiting[]> {
    if (productIds && productIds.length === 0) return [];
    const ofThese = productIds ? { in: [...productIds] } : undefined;
    const product = { select: { name: true, categoryId: true, unit: true } } as const;
    const lots = await tx.stockLot.findMany({
      where: { placeId: null, quantity: { gt: 0 }, productId: ofThese, product: { archivedAt: null } },
      select: { id: true, productId: true, quantity: true, createdAt: true, product, purchaseLines: PURCHASE_LINE },
    });
    const assets = await tx.asset.findMany({
      where: { placeId: null, archivedAt: null, productId: ofThese, product: { archivedAt: null } },
      select: { id: true, productId: true, name: true, createdAt: true, product, purchaseLines: PURCHASE_LINE },
    });
    const found: Dated[] = [
      ...lots.map((lot) => ({
        lotId: lot.id,
        assetId: null,
        productId: lot.productId,
        name: lot.product.name,
        categoryId: lot.product.categoryId,
        quantity: lot.quantity.toNumber(),
        unit: lot.product.unit,
        addedAt: lot.createdAt.getTime(),
        ...purchaseOf(lot.purchaseLines),
      })),
      ...assets.map((asset) => ({
        lotId: null,
        assetId: asset.id,
        productId: asset.productId,
        name: asset.name ?? asset.product.name,
        categoryId: asset.product.categoryId,
        quantity: 1,
        unit: asset.product.unit,
        addedAt: asset.createdAt.getTime(),
        ...purchaseOf(asset.purchaseLines),
      })),
    ];
    found.sort(
      (a, b) =>
        Number(!a.purchase) - Number(!b.purchase) ||
        b.boughtAt.localeCompare(a.boughtAt) ||
        (a.purchase?.id ?? '').localeCompare(b.purchase?.id ?? '') ||
        a.addedAt - b.addedAt ||
        (a.lotId ?? a.assetId)!.localeCompare((b.lotId ?? b.assetId)!),
    );
    return found.map(({ boughtAt: _boughtAt, addedAt: _addedAt, ...item }) => item);
  }

  private async usualPlaces(tx: Prisma.TransactionClient, productIds: string[]): Promise<Map<string, PlaceRef>> {
    const held = new Map<string, Map<string, number>>();
    const add = (productId: string, placeId: string, amount: number) => {
      const of = held.get(productId) ?? new Map<string, number>();
      held.set(productId, of.set(placeId, (of.get(placeId) ?? 0) + amount));
    };
    const where = { productId: { in: productIds }, placeId: { not: null } };
    const lots = await tx.stockLot.findMany({ where: { ...where, quantity: { gt: 0 } }, select: { productId: true, placeId: true, quantity: true } });
    for (const lot of lots) add(lot.productId, lot.placeId!, lot.quantity.toNumber());
    const assets = await tx.asset.findMany({ where: { ...where, archivedAt: null }, select: { productId: true, placeId: true } });
    for (const asset of assets) add(asset.productId, asset.placeId!, 1);
    const most = new Map([...held].map(([productId, of]) => [productId, [...of].sort(([a, x], [b, y]) => y - x || a.localeCompare(b))[0]![0]]));
    const places = await this.places.locate(tx, [...most.values()]);
    return new Map([...most].flatMap(([productId, placeId]) => (places.has(placeId) ? [[productId, places.get(placeId)!] as const] : [])));
  }
}
