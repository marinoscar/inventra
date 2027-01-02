import { ItemsController } from '../../stock/items.controller';
import { createItemSchema } from '../../stock/items.schemas';
import { placeNames, type ToolDeps } from './deps';
import { proposal } from './proposal';
import { askTool, routePermissions } from './types';

export const proposeItemTool = (deps: ToolDeps) => {
  const permission = routePermissions(ItemsController, 'create');
  return askTool({
    name: 'propose_item',
    description:
      'Propose adding a new item: kind "stock" (counted, needs quantity) or "asset" (one tracked thing), a name and details, or productId of a known product, and a placeId. The person confirms; nothing is added now.',
    effect: 'propose',
    permission,
    parameters: createItemSchema,
    async run(principal, input) {
      const known = input.productId ? await deps.products.detail(principal, input.productId) : null;
      const place = input.placeId ? (await placeNames(deps, principal)).find((each) => each.id === input.placeId) : null;
      if (input.placeId && !place) return { error: 'PLACE_NOT_FOUND', message: 'There is no such place to put things in.' };
      return proposal({
        command: { type: 'item.create', input },
        permissions: permission,
        subject: { name: known?.name ?? input.name ?? null, productId: input.productId, placeId: input.placeId ?? undefined },
        places: place ? { to: place.path } : undefined,
      });
    },
  });
};
