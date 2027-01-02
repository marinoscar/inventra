import { Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Principal } from '@marinoscar/platform-api/core';
import { Auth, CurrentPrincipal } from '@marinoscar/platform-api/identity';

import { PictureRegistry } from '../picture-source';
import { SearchQueryDto } from './search.schemas';
import { SearchService } from './search.service';

/** `/api/search`: find a thing by its name or traits. */
@ApiTags('Search')
@Controller('search')
export class SearchController {
  constructor(
    private readonly searches: SearchService,
    private readonly pictures: PictureRegistry,
  ) {}

  @Get()
  @Auth({ permissions: ['inventory:read'] })
  async search(@CurrentPrincipal() principal: Principal, @Query() query: SearchQueryDto) {
    const result = await this.searches.search(principal, query);
    const items = await this.pictures.attach(principal, result.items, (row) => [
      ...(row.assetId ? [{ key: 'assetId' as const, id: row.assetId }] : []),
      { key: 'productId' as const, id: row.productId },
    ]);
    return { ...result, items };
  }

  /** Makes the household's index again, in the background. */
  @Post('rebuild')
  @HttpCode(202)
  @Auth({ permissions: ['inventory:write'] })
  async rebuild(@CurrentPrincipal() principal: Principal) {
    await this.searches.rebuild(principal);
    return { queued: true };
  }
}
