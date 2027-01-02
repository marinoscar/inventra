import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Principal } from '@marinoscar/platform-api/core';
import { Auth, CurrentPrincipal } from '@marinoscar/platform-api/identity';

import { CreateItemDto, UndoItemDto } from './items.schemas';
import { ItemsService } from './items.service';

/** `/api/inventory/items`: adding something by hand. */
@ApiTags('Inventory')
@Controller('inventory/items')
export class ItemsController {
  constructor(private readonly items: ItemsService) {}

  @Post()
  @Auth({ permissions: ['inventory:write'] })
  @ApiOperation({ summary: 'Add a product with its first lot or asset, or another of an existing product' })
  create(@CurrentPrincipal() principal: Principal, @Body() body: CreateItemDto) {
    return this.items.create(principal, body);
  }

  @Post('undo')
  @HttpCode(200)
  @Auth({ permissions: ['inventory:write'] })
  @ApiOperation({ summary: 'Take back one add by hand, and the product it created if nothing else uses it' })
  undo(@CurrentPrincipal() principal: Principal, @Body() body: UndoItemDto) {
    return this.items.undo(principal, body);
  }
}
