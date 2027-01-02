import { Module } from '@nestjs/common';

import { PlacesModule } from '../places/places.module';
import { StockModule } from '../stock/stock.module';
import { SearchController } from './search.controller';
import { SearchIndex } from './search-index';
import { SearchRebuildHandler, SearchReindexHandler } from './search.jobs';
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
 *
 * Status: text and attribute search built (E06.1, issue #38): `GET /api/search`
 * and `POST /api/search/rebuild`. Sellers and order numbers wait for purchases
 * (#58, #59), meaning and pictures for #40.
 */
@Module({
  imports: [PlacesModule, StockModule],
  controllers: [SearchController],
  providers: [SearchIndex, SearchService, SearchReindexHandler, SearchRebuildHandler],
  exports: [SearchService],
})
export class SearchModule {}
