import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { CATEGORIES } from '@app/shared';

import { AssetsService } from '../catalog/assets.service';
import { ProductsService } from '../catalog/products.service';
import { LotsService } from '../stock/lots.service';
import type { KnownProduct } from './capture.view';

/** What the household holds of the products proposals point at, and how it keeps them. */
@Injectable()
export class CaptureProducts {
  constructor(
    private readonly products: ProductsService,
    private readonly lots: LotsService,
    private readonly assets: AssetsService,
  ) {}

  async read(tx: Prisma.TransactionClient, ids: readonly string[]): Promise<Map<string, KnownProduct>> {
    const wanted = [...new Set(ids)];
    const known = new Map<string, KnownProduct>();
    if (wanted.length === 0) return known;
    const rows = await this.products.brief(tx, wanted);
    const lots = await this.lots.byPlace(tx, wanted);
    const live = await this.assets.liveByPlace(tx, wanted);
    for (const { id, name, categoryId, archivedAt } of rows) {
      const stock = lots.filter((each) => each.productId === id);
      const assets = live.filter((each) => each.productId === id);
      const places = [
        ...stock.map((each) => ({ placeId: each.placeId, stock: each.quantity.toNumber(), assets: 0 })),
        ...assets.map((each) => ({ placeId: each.placeId, stock: 0, assets: each.count })),
      ];
      const held = stock.reduce((sum, each) => sum.plus(each.quantity), new Prisma.Decimal(0)).toNumber();
      const count = assets.reduce((sum, each) => sum + each.count, 0);
      // An emptied lot still says the household counts it.
      const trackedAs = count ? 'asset' : stock.length ? 'stock' : (CATEGORIES.find((category) => category.id === categoryId)?.trackedAs ?? null);
      known.set(id, { id, name, held: held + count, archived: archivedAt !== null, trackedAs, places });
    }
    return known;
  }
}
