import { Controller, Get, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Principal } from '@marinoscar/platform-api/core';
import { Auth, CurrentPrincipal } from '@marinoscar/platform-api/identity';

import { ListInventoryQueryDto } from './inventory.schemas';
import { InventoryService } from './inventory.service';

/** `/api/inventory`: everything the household has, as one list. */
@ApiTags('Inventory')
@Controller('inventory')
export class InventoryController {
  constructor(private readonly inventory: InventoryService) {}

  @Get()
  @Auth({ permissions: ['inventory:read'] })
  list(@CurrentPrincipal() principal: Principal, @Query() query: ListInventoryQueryDto) {
    return this.inventory.list(principal, query);
  }
}
