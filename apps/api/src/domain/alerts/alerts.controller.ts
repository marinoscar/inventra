import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Principal } from '@marinoscar/platform-api/core';
import { Auth, CurrentPrincipal } from '@marinoscar/platform-api/identity';

import { AlertsService } from './alerts.service';

/** `/api/alerts`: what expires or runs low. */
@ApiTags('Alerts')
@Controller('alerts')
export class AlertsController {
  constructor(private readonly alerts: AlertsService) {}

  @Get()
  @Auth({ permissions: ['inventory:read'] })
  list(@CurrentPrincipal() principal: Principal) {
    return this.alerts.list(principal);
  }

  @Post(':id/dismiss')
  @HttpCode(204)
  @Auth({ permissions: ['inventory:write'] })
  dismiss(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string) {
    return this.alerts.dismiss(principal, id);
  }
}
