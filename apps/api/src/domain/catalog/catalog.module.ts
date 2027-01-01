import { Module } from '@nestjs/common';

import { AssetsController } from './assets.controller';
import { AssetsService } from './assets.service';
import { CategoriesController } from './categories.controller';
import { FactsService } from './facts.service';
import { HoldingsRegistry } from './holdings';
import { ProductsController } from './products.controller';
import { ProductsService } from './products.service';

/**
 * What things are: products, and the individual assets a person tracks.
 *
 * Owns:
 * - Product: a reusable identity with a category and typed attributes, and its codes.
 * - Asset: one physical thing with its own identity and life.
 * - Fact: how a field of a product, asset or lot is known.
 *
 * Rules:
 * - A product never has a quantity or a place, and an asset never has a quantity.
 * - Attributes are checked by a versioned category definition, never free-form JSON.
 *   Anything else is an extra detail: searchable, and no rule depends on it.
 * - An inferred fact is stored as inferred until a person or a document confirms it,
 *   and a weaker source never replaces a stronger one.
 * - A product with stock left cannot be archived. What the catalog needs to
 *   know about places and stock, the stock context registers (`HoldingsRegistry`).
 *
 * Status: products, assets and facts built (E02, issue #20), with the category
 * registry (`categories.ts`, definitions in `@app/shared`) and `GET /api/categories` (#21).
 */
@Module({
  controllers: [CategoriesController, ProductsController, AssetsController],
  providers: [HoldingsRegistry, FactsService, ProductsService, AssetsService],
  exports: [HoldingsRegistry, FactsService, ProductsService, AssetsService],
})
export class CatalogModule {}
