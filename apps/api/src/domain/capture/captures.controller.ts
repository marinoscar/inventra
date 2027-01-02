import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Principal } from '@marinoscar/platform-api/core';
import { Auth, CurrentPrincipal } from '@marinoscar/platform-api/identity';

import { idempotencyKeySchema } from '../stock/movements.schemas';
import { stockError } from '../stock/stock.errors';
import { CaptureAcceptService } from './capture-accept.service';
import { CaptureReader } from './capture.reader';
import {
  AcceptDto,
  AcceptInvoiceDto,
  UpdateInvoiceDto,
  UpdateLineDto,
  AcceptPlaceDto,
  AlreadyHereDto,
  BoughtBeforeDto,
  BulkDto,
  CreateCaptureDto,
  LabelPhotoDto,
  ListCapturesQueryDto,
  MovePhotoDto,
  ProposalPhotosDto,
  ProposalWebDto,
  ToReviewQueryDto,
  UpdateCaptureDto,
  UpdateProposalDto,
} from './capture.schemas';
import { InvoiceAcceptService } from './invoice-accept.service';
import { CaptureToReview } from './capture.to-review';
import { CapturesService } from './captures.service';
import { PlaceAcceptService } from './place-accept.service';
import { ProposalPhotosService } from './proposal-photos.service';

const uuid = (id: string) => id.toLowerCase();

function requiredKey(header: string | undefined): string {
  const parsed = idempotencyKeySchema.safeParse(header);
  if (!parsed.success) throw stockError('IDEMPOTENCY_KEY_REQUIRED');
  return parsed.data;
}

/** `/api/captures`: photos looked at, what was found, and adding it. */
@ApiTags('Capture')
@Controller('captures')
export class CapturesController {
  constructor(
    private readonly captures: CapturesService,
    private readonly accepts: CaptureAcceptService,
    private readonly reader: CaptureReader,
    private readonly placeAccepts: PlaceAcceptService,
    private readonly photos: ProposalPhotosService,
    private readonly reviews: CaptureToReview,
    private readonly invoices: InvoiceAcceptService,
  ) {}

  @Post()
  @Auth({ permissions: ['capture:use'] })
  @ApiOperation({ summary: 'Start a capture from stored photos' })
  create(@CurrentPrincipal() principal: Principal, @Body() body: CreateCaptureDto) {
    return this.captures.create(principal, body);
  }

  @Get()
  @Auth({ permissions: ['capture:use'] })
  list(@CurrentPrincipal() principal: Principal, @Query() query: ListCapturesQueryDto) {
    return this.reader.list(principal, query);
  }

  @Get('to-review')
  @Auth({ permissions: ['capture:use'] })
  @ApiOperation({ summary: 'The open captures, one entry each: ready, still working, needing a hand' })
  toReview(@CurrentPrincipal() principal: Principal, @Query() query: ToReviewQueryDto) {
    return this.reviews.list(principal, query);
  }

  @Get(':id')
  @Auth({ permissions: ['capture:use'] })
  get(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string) {
    return this.captures.watch(principal, uuid(id));
  }

  @Patch(':id')
  @Auth({ permissions: ['capture:use'] })
  @ApiOperation({ summary: 'Say where the things go, or what the photos are for' })
  update(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string, @Body() body: UpdateCaptureDto) {
    return this.captures.update(principal, uuid(id), body);
  }

  @Put(':id/photos/:photoId/items')
  @Auth({ permissions: ['capture:use'] })
  @ApiOperation({ summary: 'Say which items a photo shows, make it its own item, or remove it' })
  movePhoto(
    @CurrentPrincipal() principal: Principal,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('photoId', ParseUUIDPipe) photoId: string,
    @Body() body: MovePhotoDto,
  ) {
    return this.photos.move(principal, uuid(id), uuid(photoId), body);
  }

  @Post(':id/retry')
  @Auth({ permissions: ['capture:use'] })
  @ApiOperation({ summary: 'Look again at what failed' })
  retry(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string) {
    return this.captures.retry(principal, uuid(id));
  }

  @Post(':id/dismiss-failed')
  @HttpCode(200)
  @Auth({ permissions: ['capture:use'] })
  @ApiOperation({ summary: 'Stop waiting for what failed' })
  dismissFailed(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string) {
    return this.captures.dismissFailed(principal, uuid(id));
  }

  @Post(':id/bulk')
  @HttpCode(200)
  @Auth({ permissions: ['capture:use'] })
  @ApiOperation({ summary: 'Set a place or a category on many proposals, or reject them, all or nothing' })
  bulk(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string, @Body() body: BulkDto) {
    return this.captures.bulk(principal, uuid(id), body);
  }

  @Post(':id/accept')
  @Auth({ permissions: ['capture:use', 'inventory:write'] })
  @ApiHeader({ name: 'Idempotency-Key', required: true, description: 'A new value per change; repeat it to retry the same one.' })
  @ApiOperation({ summary: 'Add the chosen proposals to inventory, all or nothing' })
  accept(
    @CurrentPrincipal() principal: Principal,
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('idempotency-key') key: string | undefined,
    @Body() body: AcceptDto,
  ) {
    return this.accepts.accept(principal, uuid(id), body, requiredKey(key));
  }

  @Patch(':id/invoice')
  @Auth({ permissions: ['capture:use'] })
  @ApiOperation({ summary: 'Put right what was read about the purchase' })
  updateInvoice(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string, @Body() body: UpdateInvoiceDto) {
    return this.invoices.update(principal, uuid(id), body);
  }

  @Post(':id/accept-invoice')
  @Auth({ permissions: ['capture:use', 'inventory:write'] })
  @ApiHeader({ name: 'Idempotency-Key', required: true, description: 'A new value per change; repeat it to retry the same one.' })
  @ApiOperation({ summary: "Add a document's lines and its purchase, all or nothing" })
  acceptInvoice(
    @CurrentPrincipal() principal: Principal,
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('idempotency-key') key: string | undefined,
    @Body() body: AcceptInvoiceDto,
  ) {
    return this.invoices.accept(principal, uuid(id), body, requiredKey(key));
  }

  @Post(':id/accept-place')
  @Auth({ permissions: ['capture:use', 'places:write'] })
  @ApiHeader({ name: 'Idempotency-Key', required: true, description: 'A new value per change; repeat it to retry the same one.' })
  @ApiOperation({ summary: 'Save the place in the photos, with the ticked spots, all or nothing' })
  acceptPlace(
    @CurrentPrincipal() principal: Principal,
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('idempotency-key') key: string | undefined,
    @Body() body: AcceptPlaceDto,
  ) {
    return this.placeAccepts.accept(principal, uuid(id), body, requiredKey(key));
  }

  @Post(':id/accepts/:acceptId/undo')
  @HttpCode(200)
  @Auth({ permissions: ['capture:use', 'inventory:write'] })
  @ApiOperation({ summary: 'Undo everything one accept added' })
  undo(
    @CurrentPrincipal() principal: Principal,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('acceptId', ParseUUIDPipe) acceptId: string,
  ) {
    return this.accepts.undo(principal, uuid(id), uuid(acceptId));
  }
}

/** `/api/proposals`: one thing that may have been found. Each answers with its capture. */
@ApiTags('Capture')
@Controller('proposals')
export class ProposalsController {
  constructor(
    private readonly captures: CapturesService,
    private readonly photos: ProposalPhotosService,
    private readonly accepts: CaptureAcceptService,
    private readonly invoices: InvoiceAcceptService,
  ) {}

  @Post(':id/already-here')
  @HttpCode(200)
  @Auth({ permissions: ['capture:use', 'inventory:write'] })
  @ApiHeader({ name: 'Idempotency-Key', required: true, description: 'A new value per change; repeat it to retry the same one.' })
  @ApiOperation({ summary: 'Say what to do with something that is already here' })
  alreadyHere(
    @CurrentPrincipal() principal: Principal,
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('idempotency-key') key: string | undefined,
    @Body() body: AlreadyHereDto,
  ) {
    return this.accepts.alreadyHere(principal, uuid(id), body, requiredKey(key));
  }

  @Post(':id/bought-before')
  @HttpCode(200)
  @Auth({ permissions: ['capture:use', 'inventory:write'] })
  @ApiHeader({ name: 'Idempotency-Key', required: true, description: 'A new value per change; repeat it to retry the same one.' })
  @ApiOperation({ summary: 'Say whether these are the ones bought that have no place yet' })
  boughtBefore(
    @CurrentPrincipal() principal: Principal,
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('idempotency-key') key: string | undefined,
    @Body() body: BoughtBeforeDto,
  ) {
    return this.accepts.boughtBefore(principal, uuid(id), body, requiredKey(key));
  }

  @Put(':id/web')
  @Auth({ permissions: ['capture:use'] })
  @ApiOperation({ summary: 'Choose among the details found on the web' })
  setWeb(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string, @Body() body: ProposalWebDto) {
    return this.captures.setWeb(principal, uuid(id), body);
  }

  @Patch(':id/photos')
  @Auth({ permissions: ['capture:use'] })
  @ApiOperation({ summary: 'Give the full list of the photos of one item' })
  setPhotos(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string, @Body() body: ProposalPhotosDto) {
    return this.photos.set(principal, uuid(id), body);
  }

  @Patch(':id')
  @Auth({ permissions: ['capture:use'] })
  @ApiOperation({ summary: 'Correct a value, or answer the question' })
  update(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string, @Body() body: UpdateProposalDto) {
    return this.captures.updateProposal(principal, uuid(id), body);
  }

  @Post(':id/label-photo')
  @HttpCode(200)
  @Auth({ permissions: ['capture:use'] })
  @ApiOperation({ summary: 'Read a photo of the label into this proposal' })
  labelPhoto(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string, @Body() body: LabelPhotoDto) {
    return this.captures.readLabel(principal, uuid(id), body);
  }

  @Post(':id/reject')
  @HttpCode(200)
  @Auth({ permissions: ['capture:use'] })
  reject(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string) {
    return this.captures.reject(principal, uuid(id));
  }

  @Patch(':id/line')
  @Auth({ permissions: ['capture:use'] })
  @ApiOperation({ summary: 'Say whether a line of a document is the thing already recorded' })
  updateLine(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string, @Body() body: UpdateLineDto) {
    return this.invoices.updateLine(principal, uuid(id), body);
  }
}
