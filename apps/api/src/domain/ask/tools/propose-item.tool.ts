import { z } from 'zod';

import { date, text } from '../../catalog/fields';
import { ItemsController } from '../../stock/items.controller';
import { createItemSchema } from '../../stock/items.schemas';
import { createPurchaseSchema } from '../../stock/purchases.schemas';
import { placeNames, type ToolDeps } from './deps';
import { proposal, type ProposedCommand } from './proposal';
import { askTool, routePermissions } from './types';

/** What the person said about buying it. `unitPrice` is for one. */
const purchaseSchema = z.strictObject({
  seller: text(200).optional(),
  orderNumber: text(80).optional(),
  invoiceNumber: text(80).optional(),
  purchasedOn: date.optional(),
  currency: z.string().regex(/^[A-Z]{3}$/).optional(),
  unitPrice: z.number().nonnegative().max(999_999).multipleOf(0.01).optional(),
  returnBy: date.optional(),
  warrantyUntil: date.optional(),
});

export const proposeItemTool = (deps: ToolDeps) => {
  const permission = routePermissions(ItemsController, 'create');
  return askTool({
    name: 'propose_item',
    description:
      'Propose adding a new item: kind "stock" (counted, needs quantity) or "asset" (one tracked thing), a name and details, or productId of a known product, and a placeId. When the person says where it was bought, put that in purchase. The person confirms; nothing is added now.',
    effect: 'propose',
    permission,
    parameters: createItemSchema.safeExtend({ purchase: purchaseSchema.optional() }),
    async run(principal, { purchase, ...input }) {
      const known = input.productId ? await deps.products.detail(principal, input.productId) : null;
      const place = input.placeId ? (await placeNames(deps, principal)).find((each) => each.id === input.placeId) : null;
      if (input.placeId && !place) return { error: 'PLACE_NOT_FOUND', message: 'There is no such place to put things in.' };
      let command: ProposedCommand = { type: 'item.create', input };
      if (purchase) {
        const { unitPrice, warrantyUntil, ...bought } = purchase;
        const parsed = createPurchaseSchema.safeParse({ ...bought, lines: [{ item: input, unitPrice, warrantyUntil }] });
        if (!parsed.success) return { error: 'INVALID_ARGUMENTS', message: 'A purchase needs at least the seller, the date or a number.' };
        command = { type: 'purchase.record', input: parsed.data };
      }
      return proposal({
        command,
        permissions: permission,
        subject: { name: known?.name ?? input.name ?? null, productId: input.productId, placeId: input.placeId ?? undefined },
        places: place ? { to: place.path } : undefined,
      });
    },
  });
};
