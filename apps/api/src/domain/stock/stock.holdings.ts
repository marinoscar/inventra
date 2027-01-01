import { Injectable, OnModuleInit } from '@nestjs/common';

import { AssetsService } from '../catalog/assets.service';
import { HoldingsRegistry } from '../catalog/holdings';
import { PlaceContentsRegistry } from '../places/place-contents';
import { PlacesService } from '../places/places.service';
import { LotsService } from './lots.service';
import { MovementsService } from './movements.service';

/**
 * Where stock joins the contexts below it: what places count as held (lots and
 * assets), and what the catalog may ask about stock and places.
 */
@Injectable()
export class StockHoldings implements OnModuleInit {
  constructor(
    private readonly contents: PlaceContentsRegistry,
    private readonly holdings: HoldingsRegistry,
    private readonly lots: LotsService,
    private readonly assets: AssetsService,
    private readonly places: PlacesService,
    private readonly movements: MovementsService,
  ) {}

  onModuleInit(): void {
    this.contents.register({
      id: 'lots',
      count: (tx, ids) => this.lots.countByPlace(tx, ids),
      release: (tx, placeId) => this.lots.releaseEmpty(tx, placeId),
    });
    this.contents.register({ id: 'assets', count: (tx, ids) => this.assets.countByPlace(tx, ids) });
    this.holdings.register({
      stockLeft: (tx, productId) => this.lots.stockLeft(tx, productId),
      lots: (tx, productId) => this.lots.ofProduct(tx, productId),
      places: (tx, ids) => this.places.locate(tx, ids),
      lockPlace: (tx, id) => this.places.lockUsable(tx, id),
      isDisposed: (tx, assetId) => this.movements.isDisposed(tx, assetId),
    });
  }
}
