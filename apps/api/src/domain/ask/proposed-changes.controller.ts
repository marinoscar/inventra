import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Principal } from '@marinoscar/platform-api/core';
import { Auth, CurrentPrincipal } from '@marinoscar/platform-api/identity';

import { CATALOG_PERMISSIONS } from '../catalog/catalog.permissions';
import { ASK_PERMISSIONS } from './ask.permissions';
import { ConfirmProposalDto, EditProposalDto } from './proposed-changes.schemas';
import { ProposedChangesService } from './proposed-changes.service';

const CHANGE = { permissions: [ASK_PERMISSIONS.ASK_USE.id, CATALOG_PERMISSIONS.INVENTORY_WRITE.id] };

@ApiTags('Ask')
@Controller('proposed-changes')
export class ProposedChangesController {
  constructor(private readonly proposals: ProposedChangesService) {}

  @Get(':id')
  @Auth(CHANGE)
  @ApiOperation({ summary: 'Changes waiting for your confirmation, with before and after' })
  get(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string) {
    return this.proposals.get(principal, id);
  }

  @Patch(':id')
  @Auth(CHANGE)
  @ApiOperation({ summary: 'Edit a quantity, lot or place, and work the changes out again' })
  edit(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string, @Body() body: EditProposalDto) {
    return this.proposals.edit(principal, id, body);
  }

  @Post(':id/confirm')
  @Auth(CHANGE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Make the changes, all or none. Send the `updatedAt` you saw; 409 PROPOSAL_STALE with the new before and after when it or the stock changed.' })
  confirm(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string, @Body() body: ConfirmProposalDto) {
    return this.proposals.confirm(principal, id, body);
  }

  @Post(':id/dismiss')
  @Auth(CHANGE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Drop the proposal' })
  dismiss(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string) {
    return this.proposals.dismiss(principal, id);
  }
}
