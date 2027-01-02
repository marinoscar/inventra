import type { CliCommandRegistration } from '@marinoscar/platform-cli/core';

import { addCommand } from './add.js';
import { countCommand } from './count.js';
import { findCommand } from './find.js';
import { moveCommand } from './move.js';
import { placesCommand } from './places.js';
import { undoCommand } from './undo.js';
import { useCommand } from './use.js';

/** The inventory commands, in `--help` order. */
export const INVENTORY_COMMANDS: CliCommandRegistration[] = [findCommand, addCommand, useCommand, moveCommand, countCommand, placesCommand, undoCommand];
