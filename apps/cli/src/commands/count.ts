import type { CliCommandRegistration } from '@marinoscar/platform-cli/core';

import { placeName, type MovementResult } from '../inventory/api.js';
import { amount, execute, inventoryCommand, keyOption, undoCommandFor, type CommonOptions } from '../inventory/command.js';
import { resolveItem, resolveLot, resolvePlace } from '../inventory/resolve.js';

export const countCommand: CliCommandRegistration = (program) => {
  keyOption(inventoryCommand(program, 'count <item> <number>', 'Set what you counted'))
    .option('--place <place>', 'Where you counted, when it is kept in several')
    .action((text: string, number: string, options: CommonOptions & { place?: string }) =>
      execute('count', options, async ({ client, headers, interactive }) => {
        const countedQuantity = amount(number, { zero: true });
        const ask = { interactive };
        const item = await resolveItem(client, text, ask);
        const place = options.place ? await resolvePlace(client, options.place, ask) : undefined;
        const { lot, product } = await resolveLot(client, item, ask, place);
        const result = await client.post<MovementResult>('/movements/adjust', { lotId: lot.id, countedQuantity }, { headers });
        const after = result.lots.find((each) => each.id === lot.id)!;
        const undo = undoCommandFor(result.movement.id);
        return {
          data: {
            item: { productId: product.id, name: product.name },
            counted: countedQuantity,
            total: result.total,
            lot: { id: after.id, quantity: after.quantity, placeId: after.placeId, place: placeName(after.place) },
            movementId: result.movement.id,
            undo,
          },
          text: [`Counted ${after.quantity} ${product.name} in ${placeName(after.place)}, ${result.total} in all.`, `Undo: ${undo}`],
        };
      }),
    );
};
