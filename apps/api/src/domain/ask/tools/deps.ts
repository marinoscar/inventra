import type { Principal } from '@marinoscar/platform-api/core';

import type { PrismaService } from '../../../prisma/prisma.service';
import type { AssetsService } from '../../catalog/assets.service';
import { inHousehold } from '../../catalog/catalog.scope';
import type { ProductsService } from '../../catalog/products.service';
import type { CompletionService } from '../../capture/completion.service';
import type { ItemLookupService } from '../../capture/lookup.service';
import type { CapturesService } from '../../capture/captures.service';
import type { EvidenceService } from '../../evidence/evidence.service';
import type { PlacesService } from '../../places/places.service';
import type { PropertiesService } from '../../places/properties.service';
import type { PhotoSearchService } from '../../search/photo-search.service';
import type { SearchService } from '../../search/search.service';
import type { InventoryService } from '../../stock/inventory.service';
import type { LotsService } from '../../stock/lots.service';
import type { MovementsService } from '../../stock/movements.service';
import type { PurchasesService } from '../../stock/purchases.service';

/** The services the tools call. Those of an absent slice are not given. */
export interface ToolDeps {
  prisma: PrismaService;
  places: PlacesService;
  properties: PropertiesService;
  products: ProductsService;
  assets: AssetsService;
  inventory: InventoryService;
  lots: LotsService;
  movements: MovementsService;
  purchases: PurchasesService;
  searches: SearchService;
  photos: PhotoSearchService;
  evidence?: EvidenceService;
  captures?: CapturesService;
  lookups?: ItemLookupService;
  completions?: CompletionService;
}

/** The household's places that take new things, each with its names from the property down. */
export async function placeNames(deps: ToolDeps, principal: Principal) {
  const directory = await inHousehold(deps.prisma, principal, (tx) => deps.places.directory(tx));
  return directory.flatMap((property) => property.places.map(({ id, name, path }) => ({ id, name, path: [property.name, ...path] })));
}
