import { z } from 'zod';

import { id } from '../../catalog/fields';
import { InventoryController } from '../../stock/inventory.controller';
import { listInventoryQuerySchema } from '../../stock/inventory.schemas';
import type { ToolDeps } from './deps';
import { askTool, MAX_ROWS, routePermissions } from './types';

export const listPlaceTool = (deps: ToolDeps) =>
  askTool({
    name: 'list_place',
    description: 'What a place holds, including what is in the places inside it. Give placeId, or propertyId for a whole property.',
    effect: 'read',
    permission: routePermissions(InventoryController, 'list'),
    parameters: z.strictObject({ placeId: id.optional(), propertyId: id.optional(), page: z.number().int().min(1).max(100_000).optional() }),
    async run(principal, { placeId, propertyId, page }) {
      if (!placeId && !propertyId) return { error: 'INVALID_ARGUMENTS', message: 'Give placeId or propertyId.' };
      const found = await deps.inventory.list(principal, listInventoryQuerySchema.parse({ placeId, propertyId, page, pageSize: MAX_ROWS }));
      return { items: found.items, total: found.total, page: found.page, more: found.page < found.totalPages };
    },
  });
