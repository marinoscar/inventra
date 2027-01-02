import { Module } from '@nestjs/common';

import { CaptureModule } from '../capture/capture.module';
import { CatalogModule } from '../catalog/catalog.module';
import { EvidenceModule } from '../evidence/evidence.module';
import { PlacesModule } from '../places/places.module';
import { SearchModule } from '../search/search.module';
import { StockModule } from '../stock/stock.module';
import { isSliceEnabled } from '../../platform/slices/manifest';
import { AskCloseHandler, AskCloseTask } from './ask-close.job';
import { AskToolsService } from './ask-tools.service';
import './ask.settings';
import { McpController } from './mcp/mcp.controller';
import { McpService } from './mcp/mcp.service';
import { ConversationsController, MessagesController } from './conversations.controller';
import { ConversationsService } from './conversations.service';
import './proposed-changes.errors';
import { ProposedChangesController } from './proposed-changes.controller';
import { ProposedChangesService } from './proposed-changes.service';

const ai = isSliceEnabled('ai');

/** Files from a connected assistant are kept by the storage slice, when it is on. */
function storageModules() {
  if (!isSliceEnabled('storage')) return [];
  const storage = require('../../platform/storage/storage.config') as typeof import('../../platform/storage/storage.config');
  return [storage.StorageModule];
}

function aiModules() {
  if (!ai) return [];
  const { AiModule } = require('../../platform/ai/ai.config') as typeof import('../../platform/ai/ai.config');
  return [AiModule];
}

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
 * - `/api/mcp` (`mcp/`, #64): the same tools for a connected assistant, through
 *   OAuth or a token, whether AI is on or off. It has no tool to confirm.
 *
 * Status: the tools (#42) and the conversation (#43): `/api/conversations`,
 * `POST /api/messages/:id/stop`, held to 8 steps, 60 seconds and the
 * `ask.costLimitUsd` setting. Proposals are kept and confirmed, edited or
 * dismissed at `/api/proposed-changes/:id` (#44). The screen is `/` (#45). `get_purchase` and a purchase in
 * `propose_item` came with #59. Web lookup has no tool until #61.
 */
@Module({
  imports: [PlacesModule, CatalogModule, StockModule, SearchModule, EvidenceModule, CaptureModule, ...storageModules(), ...aiModules()],
  controllers: [McpController, ProposedChangesController, ...(ai ? [ConversationsController, MessagesController] : [])],
  providers: [AskToolsService, ProposedChangesService, McpService, ...(ai ? [ConversationsService, AskCloseHandler, AskCloseTask] : [])],
  exports: [AskToolsService],
})
export class AskModule {}
