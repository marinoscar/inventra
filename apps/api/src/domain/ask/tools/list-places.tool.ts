import { z } from 'zod';

import { id } from '../../catalog/fields';
import { PropertiesController } from '../../places/properties.controller';
import type { ToolDeps } from './deps';
import { askTool, MAX_ROWS, routePermissions } from './types';

export const listPlacesTool = (deps: ToolDeps) =>
  askTool({
    name: 'list_places',
    description: 'Without propertyId, the properties. With it, the tree of places in that property.',
    effect: 'read',
    permission: [...new Set([...routePermissions(PropertiesController, 'list'), ...routePermissions(PropertiesController, 'tree')])],
    parameters: z.strictObject({ propertyId: id.optional(), page: z.number().int().min(1).max(1000).optional() }),
    async run(principal, { propertyId, page = 1 }) {
      if (!propertyId) {
        const found = await deps.properties.list(principal, { archived: false, page, pageSize: MAX_ROWS });
        return { properties: found.items.map(({ id: propertyIdOf, name, kind }) => ({ propertyId: propertyIdOf, name, kind })), more: found.page < found.totalPages };
      }
      const tree = await deps.places.tree(principal, propertyId, false);
      const shown = tree.slice((page - 1) * MAX_ROWS, page * MAX_ROWS);
      return {
        places: shown.map(({ id: placeId, parentId, name, kind, path, contents }) => ({ placeId, parentId, name, kind, path, contents })),
        page,
        more: tree.length > page * MAX_ROWS,
      };
    },
  });
