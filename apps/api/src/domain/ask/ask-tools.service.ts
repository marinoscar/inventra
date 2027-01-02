import { Injectable, Optional } from '@nestjs/common';
import { defineTool, type AiDefinedTool } from '@marinoscar/platform-api/ai';
import type { Principal } from '@marinoscar/platform-api/core';

import { PrismaService } from '../../prisma/prisma.service';
import { CapturesService } from '../capture/captures.service';
import { CompletionService } from '../capture/completion.service';
import { ItemLookupService } from '../capture/lookup.service';
import { AssetsService } from '../catalog/assets.service';
import { ProductsService } from '../catalog/products.service';
import { EvidenceService } from '../evidence/evidence.service';
import { PlacesService } from '../places/places.service';
import { PropertiesService } from '../places/properties.service';
import { PhotoSearchService } from '../search/photo-search.service';
import { SearchService } from '../search/search.service';
import { InventoryService } from '../stock/inventory.service';
import { LotsService } from '../stock/lots.service';
import { MovementsService } from '../stock/movements.service';
import { PurchasesService } from '../stock/purchases.service';
import { buildTools, type AskTool, type ToolRequest } from './tools';

/** The tools, for the conversation and the MCP server. Each runs as the person given. */
@Injectable()
export class AskToolsService {
  private readonly tools: AskTool[];

  constructor(
    prisma: PrismaService,
    places: PlacesService,
    properties: PropertiesService,
    products: ProductsService,
    assets: AssetsService,
    inventory: InventoryService,
    lots: LotsService,
    movements: MovementsService,
    purchases: PurchasesService,
    searches: SearchService,
    photos: PhotoSearchService,
    @Optional() evidence?: EvidenceService,
    @Optional() captures?: CapturesService,
    @Optional() lookups?: ItemLookupService,
    @Optional() completions?: CompletionService,
  ) {
    const deps = { prisma, places, properties, products, assets, inventory, lots, movements, purchases, searches, photos, evidence, captures, lookups };
    this.tools = buildTools(deps).filter((tool) => (tool.name !== 'read_files' || (evidence && captures)) && (tool.name !== 'look_up_item' || lookups));
  }

  /** What this person may call. Each tool checks again when it runs. */
  available(principal: Principal): readonly AskTool[] {
    return this.tools.filter((tool) => tool.permission.every((permission) => principal.permissions.includes(permission)));
  }

  /** The same, as `AiService.runTools` takes them, bound to this person and this turn. */
  defined(principal: Principal, request: ToolRequest): AiDefinedTool[] {
    return this.available(principal).map((tool) =>
      defineTool({
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters,
        strict: false,
        execute: (args, context) => {
          if (context.userId !== principal.userId) throw new Error('A tool runs only for the person it was made for');
          return tool.execute(principal, args, request);
        },
      }),
    );
  }
}
