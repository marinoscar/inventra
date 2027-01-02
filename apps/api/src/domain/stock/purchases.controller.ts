import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Principal } from '@marinoscar/platform-api/core';
import { Auth, CurrentPrincipal } from '@marinoscar/platform-api/identity';

import { AddLinesDto, CreatePurchaseDto, ListPurchasesQueryDto, UpdatePurchaseDto } from './purchases.schemas';
import { PurchasesService } from './purchases.service';

/** `/api/purchases`: where things came from, for how much, and until when they can go back. */
@ApiTags('Purchases')
@Controller('purchases')
export class PurchasesController {
  constructor(private readonly purchases: PurchasesService) {}

  @Get()
  @Auth({ permissions: ['inventory:read'] })
  list(@CurrentPrincipal() principal: Principal, @Query() query: ListPurchasesQueryDto) {
    return this.purchases.list(principal, query);
  }

  @Get('sellers')
  @Auth({ permissions: ['inventory:read'] })
  sellers(@CurrentPrincipal() principal: Principal) {
    return this.purchases.sellers(principal);
  }

  @Get(':id')
  @Auth({ permissions: ['inventory:read'] })
  detail(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string) {
    return this.purchases.get(principal, id);
  }

  @Post()
  @Auth({ permissions: ['inventory:write'] })
  create(@CurrentPrincipal() principal: Principal, @Body() body: CreatePurchaseDto) {
    return this.purchases.record(principal, body);
  }

  @Patch(':id')
  @Auth({ permissions: ['inventory:write'] })
  update(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string, @Body() body: UpdatePurchaseDto) {
    return this.purchases.update(principal, id, body);
  }

  @Post(':id/lines')
  @Auth({ permissions: ['inventory:write'] })
  addLines(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string, @Body() body: AddLinesDto) {
    return this.purchases.addLines(principal, id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  @Auth({ permissions: ['inventory:write'] })
  remove(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string) {
    return this.purchases.remove(principal, id);
  }
}
