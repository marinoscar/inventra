import { HttpException, Injectable } from '@nestjs/common';
import type { Principal } from '@marinoscar/platform-api/core';
import type { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';

import { PrismaService } from '../../prisma/prisma.service';
import { AssetsService } from '../catalog/assets.service';
import { inHousehold, lockProduct } from '../catalog/catalog.scope';
import { ProductsService } from '../catalog/products.service';
import type { CreateItemInput, UndoItemInput } from './items.schemas';
import { LotsService } from './lots.service';
import { MovementsService, type CommandOptions } from './movements.service';
import { stockError } from './stock.errors';

export interface ItemCreated {
  productId: string;
  lotId: string | null;
  assetId: string | null;
  /** The `receive` of a lot; an asset has none. */
  movementId: string | null;
  createdProduct: boolean;
}

/** What one add made, for taking it back. */
export interface Added {
  productId: string;
  movementId: string | null;
  assetIds: readonly string[];
  createdProduct: boolean;
}

/**
 * Adding something by hand: what it is and the first of it, together or not at
 * all. And taking an add back, however it was made.
 */
@Injectable()
export class ItemsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly products: ProductsService,
    private readonly assets: AssetsService,
    private readonly lots: LotsService,
    private readonly movements: MovementsService,
  ) {}

  create(principal: Principal, input: CreateItemInput, outer?: Prisma.TransactionClient): Promise<ItemCreated> {
    const { kind, productId: existing, placeId, acquiredOn, quantity, expiresOn, serialNumber, condition, ...product } = input;
    return inHousehold(this.prisma, principal, async (tx) => {
      // The schema guarantees a name without `productId`, and a quantity for stock.
      const productId = existing ?? (await this.products.create(principal, { ...product, name: product.name! }, tx)).id;
      const made = { productId, createdProduct: !existing };
      if (kind === 'asset') {
        const asset = await this.assets.create(principal, { productId, placeId, acquiredOn, serialNumber, condition }, tx);
        return { ...made, lotId: null, assetId: asset.id, movementId: null };
      }
      const received = { productId, placeId, quantity: quantity!, acquiredOn, expiresOn };
      const done = await this.movements.receive(principal, received, { key: `item:${randomUUID()}` }, tx);
      return { ...made, lotId: done.lots[0]!.id, assetId: null, movementId: done.movement.id };
    }, outer);
  }

  /**
   * The Undo of adding by hand. Doing it twice changes nothing. `createdProduct`
   * is what the add answered; claiming it for an older product gains nothing, as
   * only one with nothing left is archived, which this permission allows anyway.
   */
  undo(principal: Principal, { productId, movementId, assetId, createdProduct }: UndoItemInput): Promise<{ productArchived: boolean }> {
    const added = { productId, movementId: movementId ?? null, assetIds: assetId ? [assetId] : [], createdProduct };
    return inHousehold(this.prisma, principal, async (tx) => {
      // Only what an add by hand answers: a `receive` of that product, never another movement of the history.
      if (movementId && !(await this.movements.isReceiveOf(tx, movementId, productId))) throw stockError('UNDO_NOT_POSSIBLE');
      return { productArchived: await this.takeBack(principal, added, { key: `item-undo:${movementId ?? assetId}` }, tx) };
    });
  }

  /**
   * Reverses one add in the caller's transaction: the movement is undone, the
   * assets it made are archived, and a product it created is archived when
   * nothing else has been added to it since. What was already taken back is left.
   * Answers whether the product is archived by this.
   */
  async takeBack(principal: Principal, added: Added, options: CommandOptions, tx: Prisma.TransactionClient): Promise<boolean> {
    const { productId, movementId, assetIds, createdProduct } = added;
    // Nothing is added to the product while this decides whether it is still used.
    await lockProduct(tx, productId, createdProduct ? 'update' : 'share');
    const assets = await this.assets.ofProduct(tx, productId);
    if (assetIds.some((id) => !assets.some((asset) => asset.id === id))) throw stockError('UNDO_NOT_POSSIBLE');
    if (movementId) {
      try {
        await this.movements.undo(principal, movementId, options, tx);
      } catch (error) {
        // Someone undid this one from the history already: it is gone, which is what was asked.
        const body = error instanceof HttpException ? (error.getResponse() as { code?: string }) : null;
        if (body?.code !== 'ALREADY_UNDONE') throw error;
      }
    }
    for (const assetId of assetIds) {
      // Moved or disposed of since: that happened to a real thing, so it is not hidden.
      if (await this.movements.hasStandingMovements(tx, assetId)) throw stockError('UNDO_NOT_POSSIBLE');
      await this.assets.setArchived(principal, assetId, true, tx);
    }
    if (!createdProduct) return false;
    // Kept when something else has been added to it since.
    const others = assets.some((asset) => !asset.archivedAt && !assetIds.includes(asset.id));
    if (others || !(await this.lots.stockLeft(tx, productId)).isZero()) return false;
    await this.products.setArchived(principal, productId, true, {}, tx);
    return true;
  }
}
