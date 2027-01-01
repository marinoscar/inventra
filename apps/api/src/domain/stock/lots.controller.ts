import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Principal } from '@marinoscar/platform-api/core';
import { Auth, CurrentPrincipal } from '@marinoscar/platform-api/identity';

import { PictureRegistry } from '../picture-source';
import { CreateLotDto, UpdateLotDto } from './lots.schemas';
import { LotsService } from './lots.service';

/** `/api/lots`: amounts held. A product's lots are read with `GET /api/products/:id`. */
@ApiTags('Stock lots')
@Controller('lots')
export class LotsController {
  constructor(
    private readonly lots: LotsService,
    private readonly pictures: PictureRegistry,
  ) {}

  @Get(':id')
  @Auth({ permissions: ['inventory:read'] })
  async detail(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string) {
    const lot = await this.lots.detail(principal, id);
    // A lot without its own shows its product's.
    return this.pictures.attachOne(principal, lot, [
      { key: 'lotId', id: lot.id },
      { key: 'productId', id: lot.productId },
    ]);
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
