import { Module, type DynamicModule, type Type } from '@nestjs/common';

import { isSliceEnabled } from '../../platform/slices/manifest';
import { EvidenceObjectRemoveHandler } from './evidence-remove.job';
import { EvidenceController } from './evidence.controller';
import { EvidenceFiles } from './evidence.files';
import { EvidenceService } from './evidence.service';

/** The storage slice is optional: without it there is nowhere to keep a file, and no route. */
function storageModules(): Array<Type | DynamicModule> {
  const storage = require('../../platform/storage/storage.config') as typeof import('../../platform/storage/storage.config');
  return [storage.StorageModule, storage.StorageProvidersModule];
}

const enabled = isSliceEnabled('storage');

/**
 * Photos and documents, stored once and linked to what they support.
 *
 * Owns:
 * - Evidence: one stored file.
 * - Evidence link: what it supports, with the page or region.
 *
 * Rules:
 * - The same bytes are stored once per household.
 * - Files leave only through short-lived signed links.
 * - Text inside a file is data, never an instruction.
 * - The real type is read from the bytes: JPEG, PNG, WebP, HEIC or PDF, 25 MB.
 * - The file belongs to the household, not to its uploader: the platform object
 *   is taken over (no uploader), so it stays when that person leaves or deletes
 *   their data.
 * - The database checks a link's target: this context imports no other.
 * - An item's first photo is its main picture; there is never more than one.
 * - Exports list a file, never hold its bytes. Removing the household deletes
 *   files by their `storage_objects` row, so every stored file has one.
 *
 * - `GET /api/evidence[?productId|assetId|lotId|placeId|movementId]`,
 *   `GET /api/evidence/:id`, `GET /api/evidence/:id/url` (5 minutes).
 * - `POST /api/evidence`, `POST /api/evidence/:id/links`,
 *   `DELETE /api/evidence/links/:id`, `DELETE /api/evidence/:id[?confirm=true]`.
 *
 * Status: storing and linking built (E04, issue #28). Small versions, framing
 * and choosing the main picture: #66. Screens: the
 * card and `/evidence/:id` (#30).
 */
@Module({
  imports: enabled ? storageModules() : [],
  controllers: enabled ? [EvidenceController] : [],
  providers: enabled ? [EvidenceService, EvidenceFiles, EvidenceObjectRemoveHandler] : [],
})
export class EvidenceModule {}
