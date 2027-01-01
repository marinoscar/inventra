import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Principal } from '@marinoscar/platform-api/core';
import { Auth, CurrentPrincipal } from '@marinoscar/platform-api/identity';

import { ArchiveProductQueryDto, CreateProductDto, ListProductsQueryDto, UpdateProductDto } from './products.schemas';
import { ProductsService } from './products.service';

/** `/api/products`: what things are. A product is returned with its lots, assets and facts. */
@ApiTags('Products')
@Controller('products')
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  @Get()
  @Auth({ permissions: ['inventory:read'] })
  list(@CurrentPrincipal() principal: Principal, @Query() query: ListProductsQueryDto) {
    return this.products.list(principal, query);
  }

  @Get(':id')
  @Auth({ permissions: ['inventory:read'] })
  detail(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string) {
    return this.products.detail(principal, id);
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
