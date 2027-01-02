import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Principal } from '@marinoscar/platform-api/core';
import { Auth, CurrentPrincipal } from '@marinoscar/platform-api/identity';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import { ItemLookupService } from './lookup.service';

const choice = z.coerce.number().int().min(0).max(1);

class LookupQueryDto extends createZodDto(z.object({ choice: choice.optional() })) {}
class AcceptLookupDto extends createZodDto(
  z.strictObject({ fields: z.array(z.string().max(80)).min(1).max(100), choice: choice.nullish() }),
) {}

/** `/api/products/:id/lookup`: what the web says about an item, and adding it. */
@ApiTags('Capture')
@Controller('products/:id/lookup')
export class ProductLookupController {
  constructor(private readonly lookups: ItemLookupService) {}

  @Get()
  @Auth({ permissions: ['inventory:read'] })
  @ApiOperation({ summary: 'What was found on the web about an item' })
  get(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string, @Query() query: LookupQueryDto) {
    return this.lookups.ofProduct(principal, id, query.choice ?? null);
  }

  @Post()
  @HttpCode(200)
  @Auth({ permissions: ['capture:use'] })
  @ApiOperation({ summary: 'Find out more about an item on the web' })
  start(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string) {
    return this.lookups.start(principal, id);
  }

  @Put()
  @Auth({ permissions: ['inventory:write'] })
  @ApiOperation({ summary: 'Add details found on the web to an item' })
  accept(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string, @Body() body: AcceptLookupDto) {
    return this.lookups.accept(principal, id, body);
  }
}
