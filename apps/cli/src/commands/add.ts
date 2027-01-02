import type { CliCommandRegistration } from '@marinoscar/platform-cli/core';

import { placeName, type MovementResult, type Product } from '../inventory/api.js';
import { amount, execute, inventoryCommand, keyOption, undoCommandFor, type CommonOptions } from '../inventory/command.js';
import { one, resolveItem, resolvePlace, rowsNamed } from '../inventory/resolve.js';

interface AddOptions extends CommonOptions {
  quantity: string;
  place?: string;
  property?: string;
}

export const addCommand: CliCommandRegistration = (program) => {
  keyOption(inventoryCommand(program, 'add <name>', 'Record new stock'))
    .option('--quantity <number>', 'How many', '1')
    .option('--place <place>', 'Where: name, path or id')
    .option('--property <name>', 'The property of --place')
    .action((name: string, options: AddOptions) =>
      execute('add', options, async ({ client, headers, interactive }) => {
        const quantity = amount(options.quantity);
        const ask = { interactive };
        const place = options.place ? await resolvePlace(client, options.place, ask, options.property) : undefined;
        // Stock goes to the item of that name; only a new name makes a new item.
        const { exact } = await rowsNamed(client, name);
        const isId = /^[0-9a-f-]{36}$/i.test(name);
        const existing = isId
          ? await resolveItem(client, name, ask)
          : exact.length
            ? await one(name, exact, (row) => ({ id: row.assetId ?? row.productId, label: `${row.name} (${row.totalQuantity} ${row.unit})` }), ask, '')
            : undefined;
        const productId = existing?.productId ?? (await client.post<Product>('/products', { name })).id;
        const result = await client.post<MovementResult>(
          '/movements/receive',
          { productId, quantity, ...(place ? { placeId: place.id } : {}) },
          { headers },
        );
        const lot = result.lots[0]!;
        const title = existing?.name ?? name;
        const undo = undoCommandFor(result.movement.id);
        return {
          data: {
            item: { productId, name: title, created: !existing },
            added: quantity,
            total: result.total,
            lot: { id: lot.id, quantity: lot.quantity, placeId: lot.placeId, place: placeName(lot.place) },
            movementId: result.movement.id,
            undo,
          },
          text: [`Added ${quantity} ${title}${existing ? '' : ' (new item)'}. Now ${result.total}, in ${placeName(lot.place)}.`, `Undo: ${undo}`],
        };
      }),
    );
};
