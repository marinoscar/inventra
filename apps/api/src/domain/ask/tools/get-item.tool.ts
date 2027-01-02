import { z } from 'zod';

import { AssetsController } from '../../catalog/assets.controller';
import { id } from '../../catalog/fields';
import { ProductsController } from '../../catalog/products.controller';
import type { ToolDeps } from './deps';
import { askTool, cut, MAX_ROWS, routePermissions } from './types';

export const getItemTool = (deps: ToolDeps) =>
  askTool({
    name: 'get_item',
    description: 'Everything about one item: details, lots and where they are, tracked units, where each detail came from and its files. Give productId or assetId.',
    effect: 'read',
    permission: [...new Set([...routePermissions(ProductsController, 'detail'), ...routePermissions(AssetsController, 'detail')])],
    parameters: z.strictObject({ productId: id.optional(), assetId: id.optional() }),
    async run(principal, { productId, assetId }) {
      if (!productId === !assetId) return { error: 'INVALID_ARGUMENTS', message: 'Give productId or assetId, not both.' };
      const of = productId ?? (await deps.assets.get(principal, assetId!)).productId;
      const { lots, assets, facts, ...product } = await deps.products.detail(principal, of);
      const held = cut(lots.filter((lot) => lot.quantity > 0));
      const units = cut(assetId ? assets.filter((asset) => asset.id === assetId) : assets);
      const known = cut(facts);
      const files = deps.evidence ? await deps.evidence.list(principal, { productId: of, page: 1, pageSize: MAX_ROWS }) : null;
      return {
        product,
        lots: held.rows,
        assets: units.rows,
        facts: known.rows,
        files: (files?.items ?? []).map(({ id: fileId, kind, title, mimeType }) => ({ fileId, kind, title, mimeType })),
        more: held.more || units.more || known.more || (files ? files.totalPages > 1 : false),
      };
    },
  });
