import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Principal } from '@marinoscar/platform-api/core';
import { Auth, CurrentPrincipal } from '@marinoscar/platform-api/identity';

import { PictureRegistry } from '../picture-source';
import { CreatePropertyDto, ListPlacesQueryDto, ListPropertiesQueryDto, UpdatePropertyDto } from './places.schemas';
import { PlacesService } from './places.service';
import { PropertiesService } from './properties.service';

/** `/api/properties`: the household's sites and each one's tree of places. */
@ApiTags('Properties')
@Controller('properties')
export class PropertiesController {
  constructor(
    private readonly properties: PropertiesService,
    private readonly places: PlacesService,
    private readonly pictures: PictureRegistry,
  ) {}

  @Get()
  @Auth({ permissions: ['places:read'] })
  list(@CurrentPrincipal() principal: Principal, @Query() query: ListPropertiesQueryDto) {
    return this.properties.list(principal, query);
  }

  @Post()
  @Auth({ permissions: ['places:write'] })
  create(@CurrentPrincipal() principal: Principal, @Body() body: CreatePropertyDto) {
    return this.properties.create(principal, body);
  }

  @Patch(':id')
  @Auth({ permissions: ['places:write'] })
  update(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string, @Body() body: UpdatePropertyDto) {
    return this.properties.update(principal, id, body);
  }

  @Post(':id/archive')
  @HttpCode(200)
  @Auth({ permissions: ['places:write'] })
  archive(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string) {
    return this.properties.setArchived(principal, id, true);
  }

  @Post(':id/restore')
  @HttpCode(200)
  @Auth({ permissions: ['places:write'] })
  restore(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string) {
    return this.properties.setArchived(principal, id, false);
  }

  @Get(':id/places')
  @Auth({ permissions: ['places:read'] })
  async tree(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string, @Query() query: ListPlacesQueryDto) {
    const places = await this.places.tree(principal, id, query.archived);
    return this.pictures.attach(principal, places, (place) => [{ key: 'placeId', id: place.id }]);
  }
}
