import { Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Principal } from '@marinoscar/platform-api/core';
import { Auth, CurrentPrincipal } from '@marinoscar/platform-api/identity';

import { FirstSearchRecorder } from '../../platform/onboarding/first-search';
import { PictureRegistry } from '../picture-source';
import { PhotoSearchService } from './photo-search.service';
import { NotThisOneDto, PhotoSearchDto, SearchQueryDto } from './search.schemas';
import { SearchService } from './search.service';

/** `/api/search`: find a thing by its name, traits, meaning or picture. */
@ApiTags('Search')
@Controller('search')
export class SearchController {
  constructor(
    private readonly searches: SearchService,
    private readonly pictures: PictureRegistry,
    private readonly photos: PhotoSearchService,
    private readonly firstSearch: FirstSearchRecorder,
  ) {}

  @Get()
  @Auth({ permissions: ['inventory:read'] })
  async search(@CurrentPrincipal() principal: Principal, @Query() query: SearchQueryDto) {
    const result = await this.searches.search(principal, query);
    if (query.q) await this.firstSearch.searched(principal.userId);
    const items = await this.pictures.attach(principal, result.items, (row) => [
      ...(row.assetId ? [{ key: 'assetId' as const, id: row.assetId }] : []),
      { key: 'productId' as const, id: row.productId },
    ]);
    return { ...result, items };
  }

  /** Finds by a picture the caller has just uploaded. */
  @Post('photo')
  @HttpCode(200)
  @Auth({ permissions: ['inventory:read'] })
  photo(@CurrentPrincipal() principal: Principal, @Body() body: PhotoSearchDto) {
    return this.photos.search(principal, body);
  }

  /** "Not this one": only counted. */
  @Post('reject')
  @HttpCode(204)
  @Auth({ permissions: ['inventory:read'] })
  async reject(@CurrentPrincipal() principal: Principal, @Body() body: NotThisOneDto) {
    await this.searches.notThisOne(principal, body);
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
