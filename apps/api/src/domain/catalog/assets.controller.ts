import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Principal } from '@marinoscar/platform-api/core';
import { Auth, CurrentPrincipal } from '@marinoscar/platform-api/identity';

import { PictureRegistry } from '../picture-source';
import { CreateAssetDto, UpdateAssetDto } from './assets.schemas';
import { AssetsService } from './assets.service';

/** `/api/assets`: things tracked one by one. `GET /api/products/:id` returns them with their product. */
@ApiTags('Assets')
@Controller('assets')
export class AssetsController {
  constructor(
    private readonly assets: AssetsService,
    private readonly pictures: PictureRegistry,
  ) {}

  @Get(':id')
  @Auth({ permissions: ['inventory:read'] })
  async detail(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string) {
    const asset = await this.assets.get(principal, id);
    return this.pictures.attachOne(principal, asset, [
      { key: 'assetId', id: asset.id },
      { key: 'productId', id: asset.productId },
    ]);
  }

  @Post()
  @Auth({ permissions: ['inventory:write'] })
  create(@CurrentPrincipal() principal: Principal, @Body() body: CreateAssetDto) {
    return this.assets.create(principal, body);
  }

  @Patch(':id')
  @Auth({ permissions: ['inventory:write'] })
  update(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string, @Body() body: UpdateAssetDto) {
    return this.assets.update(principal, id, body);
  }

  @Post(':id/archive')
  @HttpCode(200)
  @Auth({ permissions: ['inventory:write'] })
  archive(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string) {
    return this.assets.setArchived(principal, id, true);
  }

  @Post(':id/restore')
  @HttpCode(200)
  @Auth({ permissions: ['inventory:write'] })
  restore(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string) {
    return this.assets.setArchived(principal, id, false);
  }
}
