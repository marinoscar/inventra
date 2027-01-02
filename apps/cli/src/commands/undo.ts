import type { CliCommandRegistration } from '@marinoscar/platform-cli/core';

import type { MovementResult } from '../inventory/api.js';
import { execute, inventoryCommand, keyOption, type CommonOptions } from '../inventory/command.js';

export const undoCommand: CliCommandRegistration = (program) => {
  keyOption(inventoryCommand(program, 'undo <movement-id>', 'Take back a change')).action((id: string, options: CommonOptions) =>
    execute('undo', options, async ({ client, headers }) => {
      const result = await client.post<MovementResult>(`/movements/${encodeURIComponent(id)}/undo`, undefined, { headers });
      const total = result.total === null ? '' : ` Now ${result.total}.`;
      return {
        data: { undid: id, movementId: result.movement.id, total: result.total },
        text: [`Undone.${total}`],
      };
    }),
  );
};
