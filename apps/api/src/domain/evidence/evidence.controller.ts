import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Principal } from '@marinoscar/platform-api/core';
import { Auth, CurrentPrincipal } from '@marinoscar/platform-api/identity';

import { CreateEvidenceDto, CreateLinkDto, DeleteEvidenceQueryDto, FocusDto, ListEvidenceQueryDto, MainPictureDto, PdfPreviewDto } from './evidence.schemas';
import { EvidenceService } from './evidence.service';

/** `/api/evidence`: photos and documents, their links, and the expiring addresses of the files. */
@ApiTags('Evidence')
@Controller('evidence')
export class EvidenceController {
  constructor(private readonly evidence: EvidenceService) {}

  @Get()
  @Auth({ permissions: ['inventory:read'] })
  list(@CurrentPrincipal() principal: Principal, @Query() query: ListEvidenceQueryDto) {
    return this.evidence.list(principal, query);
  }

  @Get(':id')
  @Auth({ permissions: ['inventory:read'] })
  detail(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string) {
    return this.evidence.detail(principal, id);
  }

  @Get(':id/url')
  @Auth({ permissions: ['inventory:read'] })
  url(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string) {
    return this.evidence.url(principal, id);
  }

  @Patch(':id/focus')
  @Auth({ permissions: ['inventory:write'] })
  focus(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string, @Body() body: FocusDto) {
    return this.evidence.setFocus(principal, id, body.focus);
  }

  /** Page 1 of a PDF, drawn by the browser and uploaded through the objects API. */
  @Put(':id/preview')
  @Auth({ permissions: ['inventory:write'] })
  preview(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string, @Body() body: PdfPreviewDto) {
    return this.evidence.setPdfPreview(principal, id, body.storageObjectId);
  }

  @Post()
  @Auth({ permissions: ['inventory:write'] })
  register(@CurrentPrincipal() principal: Principal, @Body() body: CreateEvidenceDto) {
    return this.evidence.register(principal, body);
  }

  @Post(':id/links')
  @Auth({ permissions: ['inventory:write'] })
  addLink(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string, @Body() body: CreateLinkDto) {
    return this.evidence.addLink(principal, id, body);
  }

  @Delete('links/:id')
  @HttpCode(204)
  @Auth({ permissions: ['inventory:write'] })
  async removeLink(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.evidence.removeLink(principal, id);
  }

  @Delete(':id')
  @HttpCode(204)
  @Auth({ permissions: ['inventory:write'] })
  async remove(
    @CurrentPrincipal() principal: Principal,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: DeleteEvidenceQueryDto,
  ): Promise<void> {
    await this.evidence.remove(principal, id, query.confirm);
  }
}

/** `/api/inventory/{products,assets,places}/:id/main-picture`: which photo stands for a record. */
@ApiTags('Evidence')
@Controller('inventory')
export class MainPictureController {
  constructor(private readonly evidence: EvidenceService) {}

  @Put('products/:id/main-picture')
  @HttpCode(204)
  @Auth({ permissions: ['inventory:write'] })
  product(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string, @Body() body: MainPictureDto) {
    return this.evidence.setMainPicture(principal, { key: 'productId', id }, body.evidenceId);
  }

  @Put('assets/:id/main-picture')
  @HttpCode(204)
  @Auth({ permissions: ['inventory:write'] })
  asset(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string, @Body() body: MainPictureDto) {
    return this.evidence.setMainPicture(principal, { key: 'assetId', id }, body.evidenceId);
  }

  @Put('places/:id/main-picture')
  @HttpCode(204)
  @Auth({ permissions: ['inventory:write'] })
  place(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string, @Body() body: MainPictureDto) {
    return this.evidence.setMainPicture(principal, { key: 'placeId', id }, body.evidenceId);
  }
}
