import type { CliCommandRegistration } from '@marinoscar/platform-cli/core';

import type { Page, Row } from '../inventory/api.js';
import { execute, inventoryCommand, type CommonOptions } from '../inventory/command.js';
import { notFound } from '../inventory/errors.js';
import { resolveProperty } from '../inventory/resolve.js';

export const whereLine = (row: Row): string => {
  const places = row.places.map((place) => `${place.path.join('/')} (${place.quantity})`);
  if (row.unplacedQuantity > 0) places.push(`no place (${row.unplacedQuantity})`);
  return places.join(', ') || 'none held';
};

export const findCommand: CliCommandRegistration = (program) => {
  inventoryCommand(program, 'find <words...>', 'Find things and where they are')
    .option('--property <name>', 'Only in this property (name or id)')
    .action((words: string[], options: CommonOptions & { property?: string }) =>
      execute('find', options, async ({ client, interactive }) => {
        const q = words.join(' ');
        const property = options.property ? await resolveProperty(client, options.property, { interactive }) : undefined;
        const found = await client.get<Page<Row>>('/search', { query: { q, propertyId: property?.id, pageSize: 20 } });
        if (found.total === 0) throw notFound(`Nothing found for "${q}".`);
        const items = found.items.map(({ productId, assetId, name, totalQuantity, unit, places, unplacedQuantity }) => ({
          id: assetId ?? productId,
          productId,
          assetId,
          name,
          quantity: totalQuantity,
          unit,
          places,
          unplacedQuantity,
        }));
        const text = found.items.flatMap((row) => [
          `${row.name}  ${row.totalQuantity} ${row.unit}  ${row.assetId ?? row.productId}`,
          `  ${whereLine(row)}`,
        ]);
        if (found.total > found.items.length) text.push(`${found.total - found.items.length} more: add words to narrow it.`);
        return { data: { total: found.total, items }, text };
      }),
    );
};
