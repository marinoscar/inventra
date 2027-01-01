import { Injectable } from '@nestjs/common';
import type { Principal } from '@marinoscar/platform-api/core';

import { PrismaService } from '../../prisma/prisma.service';
import { AssetsService } from '../catalog/assets.service';
import { inHousehold } from '../catalog/catalog.scope';
import { ProductsService } from '../catalog/products.service';
import type { CreateItemInput } from './items.schemas';
import { LotsService } from './lots.service';

export interface ItemCreated {
  productId: string;
  lotId: string | null;
  assetId: string | null;
}

/** Adding something by hand: what it is and the first of it, together or not at all. */
@Injectable()
export class ItemsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly products: ProductsService,
    private readonly assets: AssetsService,
    private readonly lots: LotsService,
  ) {}

  create(principal: Principal, input: CreateItemInput): Promise<ItemCreated> {
    const { kind, productId: existing, placeId, acquiredOn, quantity, expiresOn, serialNumber, condition, ...product } = input;
    return inHousehold(this.prisma, principal, async (tx) => {
      // The schema guarantees a name without `productId`, and a quantity for stock.
      const productId = existing ?? (await this.products.create(principal, { ...product, name: product.name! }, tx)).id;
      if (kind === 'asset') {
        const asset = await this.assets.create(principal, { productId, placeId, acquiredOn, serialNumber, condition }, tx);
        return { productId, lotId: null, assetId: asset.id };
      }
      const lot = await this.lots.receive(principal, { productId, placeId, quantity: quantity!, acquiredOn, expiresOn }, tx);
      return { productId, lotId: lot.id, assetId: null };
    });
  }
}
