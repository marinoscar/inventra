import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Principal } from '@marinoscar/platform-api/core';
import { Auth, CurrentPrincipal } from '@marinoscar/platform-api/identity';

import { CreateLotDto, UpdateLotDto } from './lots.schemas';
import { LotsService } from './lots.service';

/** `/api/lots`: amounts held. A product's lots are read with `GET /api/products/:id`. */
@ApiTags('Stock lots')
@Controller('lots')
export class LotsController {
  constructor(private readonly lots: LotsService) {}

  @Get(':id')
  @Auth({ permissions: ['inventory:read'] })
  detail(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string) {
    return this.lots.detail(principal, id);
  }

  @Post()
  @Auth({ permissions: ['inventory:write'] })
  create(@CurrentPrincipal() principal: Principal, @Body() body: CreateLotDto) {
    return this.lots.receive(principal, body);
  }

  @Patch(':id')
  @Auth({ permissions: ['inventory:write'] })
  update(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string, @Body() body: UpdateLotDto) {
    return this.lots.update(principal, id, body);
  }
}
