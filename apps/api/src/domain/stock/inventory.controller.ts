import { Controller, Get, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Principal } from '@marinoscar/platform-api/core';
import { Auth, CurrentPrincipal } from '@marinoscar/platform-api/identity';

import { PictureRegistry } from '../picture-source';
import { ListInventoryQueryDto } from './inventory.schemas';
import { InventoryService } from './inventory.service';

/** `/api/inventory`: everything the household has, as one list. */
@ApiTags('Inventory')
@Controller('inventory')
export class InventoryController {
  constructor(
    private readonly inventory: InventoryService,
    private readonly pictures: PictureRegistry,
  ) {}

  @Get()
  @Auth({ permissions: ['inventory:read'] })
  async list(@CurrentPrincipal() principal: Principal, @Query() query: ListInventoryQueryDto) {
    const result = await this.inventory.list(principal, query);
    // An asset shows its own picture, or its product's.
    const items = await this.pictures.attach(principal, result.items, (row) => [
      ...(row.assetId ? [{ key: 'assetId' as const, id: row.assetId }] : []),
      { key: 'productId' as const, id: row.productId },
    ]);
    return { ...result, items };
  }
}
