import { Module } from '@nestjs/common';
import { FirstSearchRecorder } from '../../platform/onboarding/first-search';
import { isSliceEnabled } from '../../platform/slices/manifest';

import { EvidenceModule } from '../evidence/evidence.module';
import { PlacesModule } from '../places/places.module';
import { StockModule } from '../stock/stock.module';
import { PhotoSearchService } from './photo-search.service';
import { SearchController } from './search.controller';
import { SearchAi } from './search-ai.service';
import { SearchVectors } from './search-vectors';
import { SearchIndex } from './search-index';
import { SearchEmbedHandler, SearchPhotoDiscardHandler, SearchRebuildHandler, SearchReindexHandler } from './search.jobs';
import { SearchService } from './search.service';

/**
 * Finds things by name, trait, meaning or photo, and says why they matched.
 *
 * Owns:
 * - Search index entry: derived data that can always be rebuilt.
 *
 * Rules:
 * - Exact facts come from queries; similarity only ranks and suggests.
 * - Search reads other contexts and never changes them.
 * - Text and attribute search work with AI off.
 * - A database trigger marks an entry stale in the transaction that changes its
 *   source, so no writer below this context has to know about search. A search
 *   writes a few stale entries itself, and the job `search.reindex` the rest.
 * - Facts said in words ("in the garage", "more than 5", "bought in December")
 *   are filters and are answered in `understood` (`query-parse.ts`).
 * - A word nothing holds is matched with the household's words one typing
 *   mistake away.
 * - Meaning: several vectors per entry (`what`, `use`, `looks`), compared in
 *   the API (ADR 0005), made by the job `search.embed` for texts that changed.
 *   A new model's vectors are made in the background while the old ones serve.
 * - A sentence is split by a small model into what is wanted and facts; it can
 *   only produce the filters above. Lists merge by rank (`merge.ts`).
 * - A picture is described, searched, and looked at again beside the
 *   candidates; an id that was not sent is ignored. The photo is removed by
 *   `search.photo.discard` unless it was kept.
 * - Writing entries queues `search.embed` when the person can embed, so new and
 *   edited things are findable by meaning and picture.
 * - The inventory list's words are answered here too, through `../text-match`;
 *   its own filters and sort stay.
 * - AI off, no key or a limit: words and facts answer, and say so.
 *
 * Status: text and attribute search (#38), meaning and pictures (#40):
 * `GET /api/search[?meaning=true]`, `POST /api/search/photo`, `.../reject`,
 * `.../rebuild`. Seller, purchase date, price and order and invoice numbers are found too
 * (#59): "from Northgate", "bought in December", "order NG-20418".
 */
/** Without the AI slice there is no `AiService`, and search says meaning is off. */
function aiModules() {
  if (!isSliceEnabled('ai')) return [];
  const { AiModule } = require('../../platform/ai/ai.config') as typeof import('../../platform/ai/ai.config');
  return [AiModule];
}

@Module({
  imports: [PlacesModule, StockModule, ...(isSliceEnabled('storage') ? [EvidenceModule] : []), ...aiModules()],
  controllers: [SearchController],
  providers: [
    FirstSearchRecorder,
    SearchIndex,
    SearchService,
    SearchVectors,
    SearchAi,
    PhotoSearchService,
    SearchReindexHandler,
    SearchRebuildHandler,
    SearchEmbedHandler,
    SearchPhotoDiscardHandler,
  ],
  exports: [SearchService, PhotoSearchService],
})
export class SearchModule {}
