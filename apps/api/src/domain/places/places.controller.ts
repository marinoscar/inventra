import { Body, Controller, Delete, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Principal } from '@marinoscar/platform-api/core';
import { Auth, CurrentPrincipal } from '@marinoscar/platform-api/identity';

import { CreatePlaceDto, MovePlaceDto, UpdatePlaceDto } from './places.schemas';
import { PlacesService } from './places.service';

/** `/api/places`: changes to the tree. Reading it is `GET /api/properties/:id/places`. */
@ApiTags('Places')
@Controller('places')
export class PlacesController {
  constructor(private readonly places: PlacesService) {}

  @Post()
  @Auth({ permissions: ['places:write'] })
  create(@CurrentPrincipal() principal: Principal, @Body() body: CreatePlaceDto) {
    return this.places.create(principal, body);
  }

  @Patch(':id')
  @Auth({ permissions: ['places:write'] })
  update(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string, @Body() body: UpdatePlaceDto) {
    return this.places.update(principal, id, body);
  }

  @Post(':id/move')
  @HttpCode(200)
  @Auth({ permissions: ['places:write'] })
  move(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string, @Body() body: MovePlaceDto) {
    return this.places.move(principal, id, body);
  }

  @Post(':id/archive')
  @HttpCode(200)
  @Auth({ permissions: ['places:write'] })
  archive(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string) {
    return this.places.setArchived(principal, id, true);
  }

  @Post(':id/restore')
  @HttpCode(200)
  @Auth({ permissions: ['places:write'] })
  restore(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string) {
    return this.places.setArchived(principal, id, false);
  }

  @Delete(':id')
  @HttpCode(204)
  @Auth({ permissions: ['places:write'] })
  async remove(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.places.remove(principal, id);
  }
}
