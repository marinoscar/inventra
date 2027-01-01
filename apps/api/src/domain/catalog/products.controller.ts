import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Principal } from '@marinoscar/platform-api/core';
import { Auth, CurrentPrincipal } from '@marinoscar/platform-api/identity';

import { PictureRegistry, type PictureTarget } from '../picture-source';
import { ArchiveProductQueryDto, CreateProductDto, ListProductsQueryDto, UpdateProductDto } from './products.schemas';
import { ProductsService } from './products.service';

/** `/api/products`: what things are. A product is returned with its lots, assets and facts. */
@ApiTags('Products')
@Controller('products')
export class ProductsController {
  constructor(
    private readonly products: ProductsService,
    private readonly pictures: PictureRegistry,
  ) {}

  @Get()
  @Auth({ permissions: ['inventory:read'] })
  async list(@CurrentPrincipal() principal: Principal, @Query() query: ListProductsQueryDto) {
    const result = await this.products.list(principal, query);
    const items = await this.pictures.attach(principal, result.items, (product) => [{ key: 'productId', id: product.id }]);
    return { ...result, items };
  }

  @Get(':id')
  @Auth({ permissions: ['inventory:read'] })
  async detail(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string) {
    const product = await this.products.detail(principal, id);
    // One batch for the product, its assets and its lots; each without its own shows the product's.
    const own: PictureTarget = { key: 'productId', id: product.id };
    const records: { targets: PictureTarget[] }[] = [
      { targets: [own] },
      ...product.assets.map((asset) => ({ targets: [{ key: 'assetId' as const, id: asset.id }, own] })),
      ...product.lots.map((lot) => ({ targets: [{ key: 'lotId' as const, id: lot.id }, own] })),
    ];
    const [main, ...rest] = (await this.pictures.attach(principal, records, (record) => record.targets)).map((record) => record.picture);
    return {
      ...product,
      picture: main,
      assets: product.assets.map((asset, i) => ({ ...asset, picture: rest[i] })),
      lots: product.lots.map((lot, i) => ({ ...lot, picture: rest[product.assets.length + i] })),
    };
  }

  @Post()
  @Auth({ permissions: ['inventory:write'] })
  create(@CurrentPrincipal() principal: Principal, @Body() body: CreateProductDto) {
    return this.products.create(principal, body);
  }

  @Patch(':id')
  @Auth({ permissions: ['inventory:write'] })
  update(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string, @Body() body: UpdateProductDto) {
    return this.products.update(principal, id, body);
  }

  @Post(':id/archive')
  @HttpCode(200)
  @Auth({ permissions: ['inventory:write'] })
  archive(
    @CurrentPrincipal() principal: Principal,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: ArchiveProductQueryDto,
  ) {
    return this.products.setArchived(principal, id, true, query);
  }

  @Post(':id/restore')
  @HttpCode(200)
  @Auth({ permissions: ['inventory:write'] })
  restore(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string) {
    return this.products.setArchived(principal, id, false);
  }
}
