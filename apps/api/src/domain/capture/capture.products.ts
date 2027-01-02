import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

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
    const known = new Map<string, KnownProduct>();
    for (const { id, name, categoryId, archivedAt } of await this.products.brief(tx, [...new Set(ids)])) {
      const stock = (await this.lots.stockLeft(tx, id)).toNumber();
      const assets = await this.assets.countLive(tx, id);
      const trackedAs =
        assets > 0
          ? 'asset'
          : (await this.lots.hasLots(tx, id))
            ? 'stock'
            : (CATEGORIES.find((category) => category.id === categoryId)?.trackedAs ?? null);
      known.set(id, { id, name, held: stock + assets, archived: archivedAt !== null, trackedAs });
    }
    return known;
  }
}
