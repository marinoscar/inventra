import type { CliCommandRegistration } from '@marinoscar/platform-cli/core';

import { placeName, type MovementResult } from '../inventory/api.js';
import { amount, execute, inventoryCommand, keyOption, undoCommandFor, type CommonOptions } from '../inventory/command.js';
import { resolveItem, resolveLot, resolvePlace } from '../inventory/resolve.js';

interface UseOptions extends CommonOptions {
  quantity: string;
  place?: string;
}

export const useCommand: CliCommandRegistration = (program) => {
  keyOption(inventoryCommand(program, 'use <item>', 'Record that some was used'))
    .option('--quantity <number>', 'How many', '1')
    .option('--place <place>', 'Take it from here, when it is kept in several')
    .action((text: string, options: UseOptions) =>
      execute('use', options, async ({ client, headers, interactive }) => {
        const quantity = amount(options.quantity);
        const ask = { interactive };
        const item = await resolveItem(client, text, ask);
        const place = options.place ? await resolvePlace(client, options.place, ask) : undefined;
        const { lot, product } = await resolveLot(client, item, ask, place);
        const result = await client.post<MovementResult>('/movements/use', { lotId: lot.id, quantity }, { headers });
        const after = result.lots.find((each) => each.id === lot.id)!;
        const undo = undoCommandFor(result.movement.id);
        return {
          data: {
            item: { productId: product.id, name: product.name },
            used: quantity,
            total: result.total,
            lot: { id: after.id, quantity: after.quantity, placeId: after.placeId, place: placeName(after.place) },
            movementId: result.movement.id,
            undo,
          },
          text: [`Used ${quantity} ${product.name}. ${after.quantity} left in ${placeName(after.place)}, ${result.total} in all.`, `Undo: ${undo}`],
        };
      }),
    );
};
