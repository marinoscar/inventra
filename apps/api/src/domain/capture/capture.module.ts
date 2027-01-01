import { Module } from '@nestjs/common';

import { isSliceEnabled } from '../../platform/slices/manifest';
import { CatalogModule } from '../catalog/catalog.module';
import { EvidenceModule } from '../evidence/evidence.module';
import { PlacesModule } from '../places/places.module';
import { StockModule } from '../stock/stock.module';
import { CaptureAcceptService } from './capture-accept.service';
import { CaptureReader } from './capture.reader';
import { CaptureResults } from './capture.results';
import { CapturesController, ProposalsController } from './captures.controller';
import { CapturesService } from './captures.service';
import { CaptureIdentifyHandler } from './identify.job';

/** A capture starts from stored photos: without storage there is nothing to look at, and no route. */
const enabled = isSliceEnabled('storage');

/**
 * Turns a photo, document or web lookup into proposals a person reviews.
 *
 * Owns:
 * - Capture session: the photos or documents of one capture.
 * - Proposal: one thing that may have been found.
 * - Accept: what one "add" made, so the same key answers again and it can be undone.
 *
 * Rules:
 * - A proposal is not inventory. Only an accepted one becomes an item, through the catalog and stock commands.
 * - Identification is a queue job that calls AI on the server.
 * - A similarity score alone never confirms a match.
 * - Every change of a proposal's state is in `proposal-state.ts`; anything else is 409 `PROPOSAL_STATE`.
 * - An accept is one transaction, all or nothing, with an `Idempotency-Key`. A
 *   value the person did not change is stored as inferred, and the photo and
 *   its box become evidence of what was made.
 * - Every change to a capture locks its row first (`capture.scope.ts`).
 *
 * - `POST /api/captures`, `GET /api/captures[?status=]`, `GET /api/captures/:id`,
 *   `PATCH /api/captures/:id` (the place), `POST /api/captures/:id/retry`,
 *   `POST /api/captures/:id/accept`, `POST /api/captures/:id/accepts/:acceptId/undo`.
 * - `PATCH /api/proposals/:id`, `POST /api/proposals/:id/reject`.
 *
 * Status: sessions, proposals, accepting and undoing built (E05, issue #32).
 * `capture.identify` marks a capture failed (`IDENTIFY_NOT_AVAILABLE`) until
 * identification (#33); matching (#34) and the screens (#35) follow. Documents
 * and web lookups: E10, issue #58.
 */
@Module({
  imports: enabled ? [PlacesModule, CatalogModule, StockModule, EvidenceModule] : [],
  controllers: enabled ? [CapturesController, ProposalsController] : [],
  providers: enabled ? [CaptureReader, CapturesService, CaptureAcceptService, CaptureResults, CaptureIdentifyHandler] : [],
  exports: enabled ? [CaptureReader, CaptureResults] : [],
})
export class CaptureModule {}
