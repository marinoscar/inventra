import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiHeader, ApiTags } from '@nestjs/swagger';
import type { Principal } from '@marinoscar/platform-api/core';
import { Auth, CurrentPrincipal } from '@marinoscar/platform-api/identity';

import {
  AdjustDto,
  DisposeDto,
  ListMovementsQueryDto,
  MoveAllDto,
  MoveDto,
  PutAwayDto,
  PutAwayQueryDto,
  UndoPutAwayDto,
  ReceiveDto,
  UseDto,
  idempotencyKeySchema,
} from './movements.schemas';
import { MovementsService, type CommandOptions } from './movements.service';
import { PutAwayService } from './put-away.service';
import { stockError } from './stock.errors';

const HEADER = 'Idempotency-Key';
const KEY_HEADER = { name: HEADER, required: true, description: 'A new value per change; repeat it to retry the same one.' };

function command(key: string | undefined): CommandOptions {
  const parsed = idempotencyKeySchema.safeParse(key);
  if (!parsed.success) throw stockError('IDEMPOTENCY_KEY_REQUIRED');
  return { key: parsed.data };
}

/** `/api/movements`: every change in quantity or place, and the history of them. */
@ApiTags('Movements')
@Controller('movements')
export class MovementsController {
  constructor(
    private readonly movements: MovementsService,
    private readonly waiting: PutAwayService,
  ) {}

  @Get('put-away')
  @Auth({ permissions: ['inventory:read'] })
  waitingList(@CurrentPrincipal() principal: Principal, @Query() query: PutAwayQueryDto) {
    return this.waiting.list(principal, query);
  }

  @Post('put-away')
  @Auth({ permissions: ['inventory:write'] })
  @ApiHeader(KEY_HEADER)
  putAway(@CurrentPrincipal() principal: Principal, @Headers('idempotency-key') key: string | undefined, @Body() body: PutAwayDto) {
    return this.movements.putAway(principal, body, command(key));
  }

  @Post('put-away/undo')
  @Auth({ permissions: ['inventory:write'] })
  @ApiHeader(KEY_HEADER)
  undoPutAway(@CurrentPrincipal() principal: Principal, @Headers('idempotency-key') key: string | undefined, @Body() body: UndoPutAwayDto) {
    return this.movements.undoPutAway(principal, body, command(key));
  }

  @Get()
  @Auth({ permissions: ['inventory:read'] })
  list(@CurrentPrincipal() principal: Principal, @Query() query: ListMovementsQueryDto) {
    return this.movements.list(principal, query);
  }

  @Post('receive')
  @Auth({ permissions: ['inventory:write'] })
  @ApiHeader(KEY_HEADER)
  receive(@CurrentPrincipal() principal: Principal, @Headers('idempotency-key') key: string | undefined, @Body() body: ReceiveDto) {
    return this.movements.receive(principal, body, command(key));
  }

  @Post('use')
  @Auth({ permissions: ['inventory:write'] })
  @ApiHeader(KEY_HEADER)
  use(@CurrentPrincipal() principal: Principal, @Headers('idempotency-key') key: string | undefined, @Body() body: UseDto) {
    return this.movements.use(principal, body, command(key));
  }

  @Post('move')
  @Auth({ permissions: ['inventory:write'] })
  @ApiHeader(KEY_HEADER)
  move(@CurrentPrincipal() principal: Principal, @Headers('idempotency-key') key: string | undefined, @Body() body: MoveDto) {
    return this.movements.move(principal, body, command(key));
  }

  @Post('move-all')
  @Auth({ permissions: ['inventory:write'] })
  @ApiHeader(KEY_HEADER)
  moveAll(@CurrentPrincipal() principal: Principal, @Headers('idempotency-key') key: string | undefined, @Body() body: MoveAllDto) {
    return this.movements.moveAll(principal, body, command(key));
  }

  @Post('adjust')
  @Auth({ permissions: ['inventory:write'] })
  @ApiHeader(KEY_HEADER)
  adjust(@CurrentPrincipal() principal: Principal, @Headers('idempotency-key') key: string | undefined, @Body() body: AdjustDto) {
    return this.movements.adjust(principal, body, command(key));
  }

  @Post('dispose')
  @Auth({ permissions: ['inventory:write'] })
  @ApiHeader(KEY_HEADER)
  dispose(@CurrentPrincipal() principal: Principal, @Headers('idempotency-key') key: string | undefined, @Body() body: DisposeDto) {
    return this.movements.dispose(principal, body, command(key));
  }

  @Post(':id/undo')
  @Auth({ permissions: ['inventory:write'] })
  @ApiHeader(KEY_HEADER)
  undo(@CurrentPrincipal() principal: Principal, @Headers('idempotency-key') key: string | undefined, @Param('id', ParseUUIDPipe) id: string) {
    return this.movements.undo(principal, id.toLowerCase(), command(key));
  }
}
