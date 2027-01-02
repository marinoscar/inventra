import { Module } from '@nestjs/common';

import { CaptureModule } from '../capture/capture.module';
import { CatalogModule } from '../catalog/catalog.module';
import { EvidenceModule } from '../evidence/evidence.module';
import { PlacesModule } from '../places/places.module';
import { SearchModule } from '../search/search.module';
import { StockModule } from '../stock/stock.module';
import { AskToolsService } from './ask-tools.service';

/**
 * Answers questions from the household's records and proposes changes.
 *
 * Owns:
 * - Conversation: one person's messages in one household.
 * - Proposed change: a command waiting for confirmation.
 *
 * Rules:
 * - `tools/`, one file each, listed in `tools/index.ts`: they run as the person,
 *   check the route's permission again and answer small results. `propose_*`
 *   answer a `ProposalResult` and change no inventory; only `move_item` writes,
 *   and only when `tools/move-policy.ts` allows it.
 * - Tools call the same services as the API, as the signed-in person. There is no SQL tool.
 * - Quantities and places in an answer come from a tool result.
 * - A person confirms every change except a clear move they asked for, which can be undone.
 * - The MCP server offers the same tools under the same rules.
 * - Success is reported only after the command commits.
 *
 * Status: the tools (#42), no routes or tables yet. The conversation (#43),
 * stored proposals (#44); purchases and web lookup have no tool until #59 and #61.
 */
@Module({
  imports: [PlacesModule, CatalogModule, StockModule, SearchModule, EvidenceModule, CaptureModule],
  providers: [AskToolsService],
  exports: [AskToolsService],
})
export class AskModule {}
