import { z } from 'zod';

import { PlacesController } from '../../places/places.controller';
import { createPlaceSchema, createPropertySchema } from '../../places/places.schemas';
import { PropertiesController } from '../../places/properties.controller';
import { placeNames, type ToolDeps } from './deps';
import { proposal } from './proposal';
import { askTool, routePermissions } from './types';

export const proposePlaceTool = (deps: ToolDeps) => {
  const permission = [...new Set([...routePermissions(PlacesController, 'create'), ...routePermissions(PropertiesController, 'create')])];
  return askTool({
    name: 'propose_place',
    description: 'Propose a new place (in a property, optionally inside another place) or a new property. Give "place" or "property". The person confirms.',
    effect: 'propose',
    permission,
    parameters: z.strictObject({ place: createPlaceSchema.optional(), property: createPropertySchema.optional() }),
    async run(principal, { place, property }) {
      if (!place === !property) return { error: 'INVALID_ARGUMENTS', message: 'Give place or property, not both.' };
      if (property) return proposal({ command: { type: 'property.create', input: property }, permissions: permission, subject: { name: property.name } });
      // 404 for another household's property.
      await deps.places.tree(principal, place!.propertyId, false);
      const parent = place!.parentId ? (await placeNames(deps, principal)).find((each) => each.id === place!.parentId) : null;
      if (place!.parentId && !parent) return { error: 'PLACE_NOT_FOUND', message: 'There is no such place to add inside.' };
      return proposal({
        command: { type: 'place.create', input: place! },
        permissions: permission,
        subject: { name: place!.name },
        places: parent ? { to: parent.path } : undefined,
      });
    },
  });
};
