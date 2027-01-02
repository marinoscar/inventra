import { Module, type DynamicModule, type Type } from '@nestjs/common';

import { isSliceEnabled } from '../../platform/slices/manifest';
import { EvidenceObjectRemoveHandler } from './evidence-remove.job';
import { EvidenceLocationProcessor } from './evidence-location.processor';
import { EvidencePreviewHandler } from './evidence-preview.job';
import { EvidenceController, MainPictureController } from './evidence.controller';
import { EvidenceFiles } from './evidence.files';
import { EvidencePictures } from './evidence.pictures';
import { EvidencePreviews } from './evidence.previews';
import { EvidenceService } from './evidence.service';

/** The storage slice is optional: without it there is nowhere to keep a file, and no route. */
function storageModules(): Array<Type | DynamicModule> {
  const storage = require('../../platform/storage/storage.config') as typeof import('../../platform/storage/storage.config');
  return [storage.StorageModule, storage.StorageProvidersModule, storage.ObjectProcessingModule];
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
 *   A person may choose another of its photos, never a document.
 * - No stored photo says where it was taken: location data is removed from the
 *   bytes on upload and again before the file is kept, without re-encoding.
 *   Otherwise the original is never changed. Only JPEG, PNG, WebP and HEIC of
 *   at most 25 MB are touched; other uploads pass as they are.
 * - That work is bounded (`LOCATION_LIMITS`): a file past a bound is refused,
 *   never kept unchecked; compressed PNG text past its bound is dropped. A
 *   picture of more than 80 megapixels is kept without small versions.
 * - Small versions (WebP, 320/960/1920) are storage objects of the household
 *   under `evidence-previews/`, made by a job and deleted with the original.
 *   A PDF's are made from page 1 as the browser drew it: untrusted input, taken
 *   once, only while the PDF has none. A PDF added another way stays `none`.
 * - An HEIC (HEVC) is decoded by `libheif-js` in a worker thread, one at a
 *   time, with a timeout, and refused past 80 megapixels before any pixel is
 *   decoded. It shows only through its small versions; Download gives the file.
 * - A document (PDF, invoice, manual, warranty) gets no automatic frame.
 * - A person's frame is never replaced by an automatic one or by AI.
 * - Other contexts get a record's picture from `PictureRegistry`
 *   (`../picture-source`); this context still imports none.
 * - Exports list a file, never hold its bytes. Removing the household deletes
 *   files by their `storage_objects` row, so every stored file has one.
 *
 * - `GET /api/evidence[?productId|assetId|lotId|placeId|movementId]`,
 *   `GET /api/evidence/:id`, `GET /api/evidence/:id/url` (5 minutes).
 * - `POST /api/evidence`, `POST /api/evidence/:id/links`,
 *   `DELETE /api/evidence/links/:id`, `DELETE /api/evidence/:id[?confirm=true]`.
 * - `PATCH /api/evidence/:id/focus`, `PUT /api/evidence/:id/preview` (a PDF's page 1),
 *   `PUT /api/inventory/{products,assets,places}/:id/main-picture`.
 *
 * Status: storing and linking (E04, issue #28), location removal (#29), small
 * versions, framing and the main picture (#66) and PDF page previews (#97)
 * built; bounded after review (#98). Screens: the card and `/evidence/:id`
 * (#30). HEIC small versions (#105) built.
 */
@Module({
  imports: enabled ? storageModules() : [],
  controllers: enabled ? [EvidenceController, MainPictureController] : [],
  providers: enabled
    ? [EvidenceService, EvidenceFiles, EvidencePictures, EvidencePreviews, EvidenceLocationProcessor, EvidencePreviewHandler, EvidenceObjectRemoveHandler]
    : [],
  exports: enabled ? [EvidenceService] : [],
})
export class EvidenceModule {}
