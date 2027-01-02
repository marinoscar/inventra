import { z } from 'zod';

import { id, text } from '../../catalog/fields';
import { PurchasesController } from '../../stock/purchases.controller';
import type { ToolDeps } from './deps';
import { askTool, MAX_ROWS, routePermissions } from './types';

export const getPurchaseTool = (deps: ToolDeps) =>
  askTool({
    name: 'get_purchase',
    description:
      'Where something was bought, when, for how much, its order and invoice numbers, and until when it can be returned ("estimated" is not a promise of the seller). Give one of purchaseId, productId, assetId or seller.',
    effect: 'read',
    permission: routePermissions(PurchasesController, 'detail'),
    parameters: z.strictObject({ purchaseId: id.optional(), productId: id.optional(), assetId: id.optional(), seller: text(200).optional() }),
    async run(principal, { purchaseId, productId, assetId, seller }) {
      if ([purchaseId, productId, assetId, seller].filter(Boolean).length !== 1) {
        return { error: 'INVALID_ARGUMENTS', message: 'Give exactly one of purchaseId, productId, assetId or seller.' };
      }
      if (purchaseId) return { purchases: [await deps.purchases.get(principal, purchaseId)], more: false };
      const found = await deps.purchases.list(principal, { productId, assetId, seller, page: 1, pageSize: MAX_ROWS });
      return { purchases: found.items, more: found.totalPages > 1 };
    },
  });
