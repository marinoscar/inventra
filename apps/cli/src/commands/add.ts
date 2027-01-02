import type { ApiClient } from '@marinoscar/platform-cli/api-client';
import type { CliCommandRegistration } from '@marinoscar/platform-cli/core';

import { allPages, placeName, type MovementResult, type Product } from '../inventory/api.js';
import { amount, execute, inventoryCommand, keyOption, undoCommandFor, type CommonOptions } from '../inventory/command.js';
import { refused } from '../inventory/errors.js';
import { one, resolveItem, resolvePlace, rowsNamed, terminal, type Ask } from '../inventory/resolve.js';

interface AddOptions extends CommonOptions {
  quantity: string;
  place?: string;
  property?: string;
}

/** A product of that name that the inventory does not list under it: never make a second one. */
async function productNamed(client: ApiClient, name: string, ask: Ask): Promise<{ productId: string; name: string } | undefined> {
  const named = async (archived: string) =>
    (await allPages<Product>(client, '/products', { archived })).filter((each) => each.name.trim().toLowerCase() === name.trim().toLowerCase());
  const active = await named('false');
  if (active.length === 0) {
    const [old] = await named('true');
    if (old) throw refused('PRODUCT_ARCHIVED', `${old.name} is archived (${old.id}). Restore it in the web app, or add under another name.`);
    return undefined;
  }
  const product = await one(name, active, (each) => ({ id: each.id, label: each.name }), ask, '');
  const { assets = [] } = await client.get<Product>(`/products/${product.id}`);
  if (assets.length > 0) {
    // Its things are listed under their own names: only an id, or a yes, says this is the one.
    const yes = ask.interactive && (await terminal.question(`${product.name} is tracked under other names. Add stock to it (y/N)? `));
    if (!yes || yes.trim().toLowerCase() !== 'y') {
      throw refused('NAME_TAKEN', `${product.name} is already an item (${product.id}), tracked under other names. Add to it by id.`);
    }
  }
  return { productId: product.id, name: product.name };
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
            : await productNamed(client, name, ask);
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
