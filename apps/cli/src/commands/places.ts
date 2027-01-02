import type { CliCommandRegistration } from '@marinoscar/platform-cli/core';

import { placeTree, type Place, type Property } from '../inventory/api.js';
import { execute, inventoryCommand, type CommonOptions } from '../inventory/command.js';
import { resolveProperty } from '../inventory/resolve.js';

export function treeLines(tree: { property: Property; places: Place[] }[]): string[] {
  return tree.flatMap(({ property, places }) => [
    property.name,
    ...places.map((place) => {
      const things = place.contents.lots + place.contents.assets;
      return `${'  '.repeat(place.depth)}${place.name}${things ? ` (${things})` : ''}`;
    }),
  ]);
}

export const placesCommand: CliCommandRegistration = (program) => {
  inventoryCommand(program, 'places', 'Show your places as a tree')
    .option('--property <name>', 'Only this property (name or id)')
    .action((options: CommonOptions & { property?: string }) =>
      execute('places', options, async ({ client, interactive }) => {
        const only = options.property ? await resolveProperty(client, options.property, { interactive }) : undefined;
        const tree = (await placeTree(client)).filter((each) => !only || each.property.id === only.id);
        const properties = tree.map(({ property, places }) => ({
          id: property.id,
          name: property.name,
          kind: property.kind,
          places: places.map(({ id, name, kind, depth, path, contents }) => ({ id, name, kind, depth, path, lots: contents.lots, assets: contents.assets })),
        }));
        return { data: { properties }, text: tree.length ? treeLines(tree) : ['No places yet.'] };
      }),
    );
};
