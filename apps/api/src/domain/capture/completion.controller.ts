import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Principal } from '@marinoscar/platform-api/core';
import { Auth, CurrentPrincipal } from '@marinoscar/platform-api/identity';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import { CompletionService } from './completion.service';

const id = z.uuid().toLowerCase();
const keys = z.array(z.string().max(80)).max(100);

class ItemQueryDto extends createZodDto(z.object({ assetId: id.optional() })) {}
class AddFilesDto extends createZodDto(z.strictObject({ evidenceIds: z.array(id).min(1).max(10), assetId: id.optional() })) {}
class AcceptDetailsDto extends createZodDto(
  z.strictObject({ fields: keys, keep: keys.default([]), edits: z.record(z.string().max(80), z.string().max(2000)).default({}) }),
) {}
class PageDto extends createZodDto(
  z.object({ page: z.coerce.number().int().min(1).max(1_000_000).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(20) }),
) {}

/** Files added to an item later, and what is still missing of it. */
@ApiTags('Capture')
@Controller()
export class CompletionController {
  constructor(private readonly completions: CompletionService) {}

  @Get('completeness')
  @Auth({ permissions: ['inventory:read'] })
  @ApiOperation({ summary: 'The items with the most missing' })
  incomplete(@CurrentPrincipal() principal: Principal, @Query() query: PageDto) {
    return this.completions.incomplete(principal, query);
  }

  @Get('products/:id/completion')
  @Auth({ permissions: ['inventory:read'] })
  @ApiOperation({ summary: 'What is missing of an item, and what added files say' })
  get(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) productId: string, @Query() query: ItemQueryDto) {
    return this.completions.ofItem(principal, productId, query.assetId);
  }

  @Post('products/:id/completion')
  @HttpCode(200)
  @Auth({ permissions: ['inventory:write', 'capture:use'] })
  @ApiOperation({ summary: 'Keep files with an item and read them' })
  add(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) productId: string, @Body() body: AddFilesDto) {
    return this.completions.add(principal, productId, body);
  }

  @Post('completions/:id/accept')
  @HttpCode(200)
  @Auth({ permissions: ['inventory:write'] })
  @ApiOperation({ summary: 'Add the chosen details to the item' })
  accept(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) completionId: string, @Body() body: AcceptDetailsDto) {
    return this.completions.accept(principal, completionId, body);
  }

  @Post('completions/:id/close')
  @HttpCode(200)
  @Auth({ permissions: ['inventory:write'] })
  @ApiOperation({ summary: 'Keep the files, add nothing' })
  close(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) completionId: string) {
    return this.completions.close(principal, completionId);
  }

  @Post('completions/:id/separate')
  @HttpCode(200)
  @Auth({ permissions: ['inventory:write', 'capture:use'] })
  @ApiOperation({ summary: 'The files show another thing: add it as its own item' })
  separate(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) completionId: string) {
    return this.completions.separate(principal, completionId);
  }
}
