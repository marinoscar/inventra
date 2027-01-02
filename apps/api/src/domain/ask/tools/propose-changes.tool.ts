import { z } from 'zod';

import { id } from '../../catalog/fields';
import { MovementsController } from '../../stock/movements.controller';
import type { ToolDeps } from './deps';
import { proposal, type ProposedChange } from './proposal';
import { STOCK_CHANGES, stockChange } from './stock-change';
import { askTool, MAX_ROWS, routePermissions } from './types';

const change = z.strictObject({
  kind: z.enum(STOCK_CHANGES),
  lotId: id.optional(),
  assetId: id.optional(),
  productId: id.optional(),
  placeId: id.nullable().optional(),
  toPlaceId: id.optional(),
  quantity: z.number().positive().optional(),
  countedQuantity: z.number().nonnegative().optional(),
  reason: z.string().max(120).optional(),
  acquiredOn: z.iso.date().optional(),
  expiresOn: z.iso.date().optional(),
  note: z.string().max(177).optional(),
});

export const proposeChangesTool = (deps: ToolDeps) =>
  askTool({
    name: 'propose_changes',
    description:
      'Propose changes to stock: use (lotId, quantity), move (lotId or assetId, toPlaceId), receive (productId, quantity, placeId), adjust (lotId, countedQuantity), dispose (lotId or assetId, reason). Checked and shown to the person to confirm; nothing changes now.',
    effect: 'propose',
    permission: [...new Set(STOCK_CHANGES.flatMap((kind) => routePermissions(MovementsController, kind)))],
    parameters: z.strictObject({ changes: z.array(change).min(1).max(MAX_ROWS) }),
    async run(principal, { changes }) {
      const proposed: ProposedChange[] = [];
      for (const { kind, ...input } of changes) proposed.push(await stockChange(deps, principal, kind, input));
      return proposal(...proposed);
    },
  });
