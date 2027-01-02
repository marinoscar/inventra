import type { CliCommandRegistration } from '@marinoscar/platform-cli/core';

import type { MovementResult } from '../inventory/api.js';
import { amount, execute, inventoryCommand, keyOption, undoCommandFor, type CommonOptions } from '../inventory/command.js';
import { resolveItem, resolveLot, resolvePlace } from '../inventory/resolve.js';

interface MoveOptions extends CommonOptions {
  to: string;
  from?: string;
  quantity?: string;
}

export const moveCommand: CliCommandRegistration = (program) => {
  keyOption(inventoryCommand(program, 'move <item>', 'Move something to another place'))
    .requiredOption('--to <place>', 'Where to: name, path or id')
    .option('--from <place>', 'Where from, when it is kept in several')
    .option('--quantity <number>', 'How many (all of them when left out)')
    .action((text: string, options: MoveOptions) =>
      execute('move', options, async ({ client, headers, interactive }) => {
        const quantity = options.quantity === undefined ? undefined : amount(options.quantity);
        const ask = { interactive };
        const item = await resolveItem(client, text, ask);
        const to = await resolvePlace(client, options.to, ask);
        const from = options.from ? await resolvePlace(client, options.from, ask) : undefined;
        const subject = item.assetId ? { assetId: item.assetId } : { lotId: (await resolveLot(client, item, ask, from)).lot.id };
        const result = await client.post<MovementResult>(
          '/movements/move',
          { ...subject, toPlaceId: to.id, ...(quantity === undefined ? {} : { quantity }) },
          { headers },
        );
        const moved = result.movement.quantity;
        const undo = undoCommandFor(result.movement.id);
        return {
          data: {
            item: { productId: item.productId, assetId: item.assetId, name: item.name },
            moved,
            to: { id: to.id, place: to.path },
            total: result.total,
            movementId: result.movement.id,
            undo,
          },
          text: [`Moved ${moved} ${item.name} to ${to.path}.`, `Undo: ${undo}`],
        };
      }),
    );
};
