import { addToItemTool } from './add-to-item.tool';
import type { ToolDeps } from './deps';
import { findItemsTool } from './find-items.tool';
import { getItemTool } from './get-item.tool';
import { getPurchaseTool } from './get-purchase.tool';
import { itemHistoryTool } from './item-history.tool';
import { listPlaceTool } from './list-place.tool';
import { listPlacesTool } from './list-places.tool';
import { lookUpItemTool } from './look-up-item.tool';
import { moveItemTool } from './move-item.tool';
import { proposeChangesTool } from './propose-changes.tool';
import { proposeEditTool } from './propose-edit.tool';
import { proposeItemTool } from './propose-item.tool';
import { proposePlaceTool } from './propose-place.tool';
import { readFilesTool } from './read-files.tool';
import type { AskTool } from './types';

export type { ToolDeps } from './deps';
export type { FileTarget, ProposalResult, ProposedChange, ProposedCommand } from './proposal';
export type { AskTool, ToolEffect, ToolError, ToolRequest } from './types';

/**
 * Every tool there is. There is no SQL tool, no generic write tool and none
 * that opens an address; `test/ask/tools.spec.ts` names them, so a new one is a
 * visible decision.
 */
export function buildTools(deps: ToolDeps): AskTool[] {
  return [
    findItemsTool,
    getItemTool,
    getPurchaseTool,
    listPlaceTool,
    listPlacesTool,
    itemHistoryTool,
    readFilesTool,
    lookUpItemTool,
    addToItemTool,
    proposeItemTool,
    proposePlaceTool,
    proposeEditTool,
    moveItemTool,
    proposeChangesTool,
  ].map((tool) => tool(deps));
}
