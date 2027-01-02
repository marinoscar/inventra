import { Module } from '@nestjs/common';

import { isSliceEnabled } from '../../platform/slices/manifest';
import { CatalogModule } from '../catalog/catalog.module';
import { EvidenceModule } from '../evidence/evidence.module';
import { PlacesModule } from '../places/places.module';
import { InventoryController } from './inventory.controller';
import { InventoryService } from './inventory.service';
import { ItemsController } from './items.controller';
import { ItemsService } from './items.service';
import { LotsController } from './lots.controller';
import { LotsService } from './lots.service';
import { MovementsController } from './movements.controller';
import { MovementsService } from './movements.service';
import { PutAwayService } from './put-away.service';
import { PurchasesController } from './purchases.controller';
import { PurchasesService } from './purchases.service';
import { StockHoldings } from './stock.holdings';

/**
 * How much of a product is held, where, and every change to it.
 *
 * Owns:
 * - Stock lot: a quantity of one product in one place, with its own dates.
 * - Movement: receive, use, move, adjust or dispose, with a line per lot or
 *   asset it changed (`MovementsService`, one command per kind).
 * - Purchase: where things came from, for how much, and until when they can go
 *   back, with a line per thing (`PurchasesService`). A document is an evidence
 *   link to the purchase. Each value has a fact saying how it is known.
 *
 * Rules:
 * - Movements are append-only. A mistake is corrected by a new movement.
 * - One order number once per seller and household (409 `PURCHASE_EXISTS`).
 *   A return date from a person's days per seller is an estimate and says so.
 * - A balance changes only in the same transaction as its movement, and never goes below zero.
 * - Every command takes an idempotency key.
 * - Only `MovementsService` writes a lot's quantity or an existing lot's or
 *   asset's place. An emptied lot is kept as history and holds nothing.
 *
 * - `GET|POST /api/purchases`, `GET /api/purchases/sellers`,
 *   `GET|PATCH|DELETE /api/purchases/:id`, `POST /api/purchases/:id/lines`.
 * - `POST /api/inventory/items` adds by hand and `POST /api/inventory/items/undo`
 *   takes that back. One command (`ItemsService.takeBack`) reverses any add, by
 *   hand or from a capture.
 * - A count over several lots (`MovementsService.count`) is one `adjust` movement.
 * - `GET /api/inventory` lists everything held: a row per product's stock and per asset.
 * - `POST /api/movements/{receive,use,move,move-all,adjust,dispose}` and
 *   `POST /api/movements/:id/undo`, each with an `Idempotency-Key` header, and
 *   `GET /api/movements` for the history.
 * - `GET /api/movements/put-away` lists what has no place, by purchase
 *   (`PutAwayService`); `POST /api/movements/put-away` puts up to 200 of them
 *   in one place, one movement each, and `POST /api/movements/put-away/undo`
 *   takes all of them back.
 * - Stock is not added to an archived product, and nothing archived or disposed
 *   moves. A disposed asset comes back only by undoing the disposal.
 * - An undo is a movement of the same kind with the opposite lines. It is
 *   final, and nothing is undone twice.
 *
 * Status: lots built (E02, issue #20), the inventory list (#22) and adding by
 * hand (`POST /api/inventory/items`, #23), the movement ledger (#24) and undo
 * (#25). Purchases (#59). One lot by id
 * (`GET /api/lots/:id`, #30). Putting away (#122).
 */
@Module({
  imports: [PlacesModule, CatalogModule, ...(isSliceEnabled('storage') ? [EvidenceModule] : [])],
  controllers: [InventoryController, ItemsController, LotsController, MovementsController, PurchasesController],
  providers: [PutAwayService, InventoryService, ItemsService, LotsService, MovementsService, PurchasesService, StockHoldings],
  exports: [PutAwayService, InventoryService, ItemsService, LotsService, MovementsService, PurchasesService],
})
export class StockModule {}
