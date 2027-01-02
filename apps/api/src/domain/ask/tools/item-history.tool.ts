import { z } from 'zod';

import { id } from '../../catalog/fields';
import { MovementsController } from '../../stock/movements.controller';
import { listMovementsQuerySchema } from '../../stock/movements.schemas';
import type { ToolDeps } from './deps';
import { askTool, MAX_ROWS, routePermissions } from './types';

export const itemHistoryTool = (deps: ToolDeps) =>
  askTool({
    name: 'item_history',
    description: 'What happened to an item, newest first: received, used, moved, counted, disposed of, and undone. Give productId or assetId.',
    effect: 'read',
    permission: routePermissions(MovementsController, 'list'),
    parameters: z.strictObject({ productId: id.optional(), assetId: id.optional(), page: z.number().int().min(1).max(100_000).optional() }),
    async run(principal, { productId, assetId, page }) {
      if (!productId && !assetId) return { error: 'INVALID_ARGUMENTS', message: 'Give productId or assetId.' };
      const found = await deps.movements.list(principal, listMovementsQuerySchema.parse({ productId, assetId, page, pageSize: MAX_ROWS }));
      return { movements: found.items, total: found.total, page: found.page, more: found.page < found.totalPages };
    },
  });
