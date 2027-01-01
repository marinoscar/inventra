import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Principal } from '@marinoscar/platform-api/core';
import { Auth, CurrentPrincipal } from '@marinoscar/platform-api/identity';

import { CreateEvidenceDto, CreateLinkDto, DeleteEvidenceQueryDto, ListEvidenceQueryDto } from './evidence.schemas';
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
