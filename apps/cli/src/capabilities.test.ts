import { Command } from 'commander';
import { describe, expect, it } from 'vitest';

import capabilities from '../../../packages/shared/capabilities.json' with { type: 'json' };
import { CLI_NAME } from '@app/shared';

import { INVENTORY_COMMANDS } from './commands/index.js';

describe('the capability registry', () => {
  it('names only commands that exist', () => {
    const program = new Command();
    for (const register of INVENTORY_COMMANDS) register(program);
    const commands = new Set(program.commands.map((command) => `${CLI_NAME} ${command.name()}`));
    const named = capabilities.flatMap((each) => (typeof each.cli === 'string' ? [each.cli] : []));
    expect(named.length).toBeGreaterThan(0);
    expect(named.filter((name) => !commands.has(name))).toEqual([]);
  });
});
