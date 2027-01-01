import { Module } from '@nestjs/common';

import { CatalogModule } from '../catalog/catalog.module';
import { PlacesModule } from '../places/places.module';
import { InventoryController } from './inventory.controller';
import { InventoryService } from './inventory.service';
import { ItemsController } from './items.controller';
import { ItemsService } from './items.service';
import { LotsController } from './lots.controller';
import { LotsService } from './lots.service';
import { StockHoldings } from './stock.holdings';

/**
 * How much of a product is held, where, and every change to it.
 *
 * Owns:
 * - Stock lot: a quantity of one product in one place, with its own dates.
 * - Movement: receive, use, move, adjust or dispose.
 * - Purchase: where things came from, for how much, and until when they can go back.
 *
 * Rules:
 * - Movements are append-only. A mistake is corrected by a new movement.
 * - A balance changes only in the same transaction as its movement, and never goes below zero.
 * - Every command takes an idempotency key.
 *
 * - `GET /api/inventory` lists everything held: a row per product's stock and per asset.
 *
 * Status: lots built (E02, issue #20), the inventory list (#22) and adding by
 * hand (`POST /api/inventory/items`, #23). Movements: E03, issue #4. Purchases: E10, issue #58.
 */
@Module({
  imports: [PlacesModule, CatalogModule],
  controllers: [InventoryController, ItemsController, LotsController],
  providers: [InventoryService, ItemsService, LotsService, StockHoldings],
  exports: [LotsService],
})
export class StockModule {}
