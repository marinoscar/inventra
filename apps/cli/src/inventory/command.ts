/** What every inventory command shares: options, output, errors and exit codes. */
import { randomUUID } from 'node:crypto';

import { cliName } from '@marinoscar/platform-cli';
import type { ApiClient } from '@marinoscar/platform-cli/api-client';
import type { Command } from 'commander';

import { apiClient } from './client.js';
import { INVENTORY_EXIT, InventoryError, toInventoryError } from './errors.js';
import type { Ask } from './resolve.js';

export interface CommonOptions {
  json?: boolean;
  key?: string;
}

export interface Context extends Ask {
  client: ApiClient;
  /** The Idempotency-Key header of this run's change. */
  headers: Record<string, string>;
}

/** What a command answers: the object `--json` prints, and the lines a person reads. */
export interface Outcome {
  data: Record<string, unknown>;
  text: string[];
}

const errorJson = (command: string, error: InventoryError) =>
  JSON.stringify({
    ok: false,
    command,
    error: { code: error.code, message: error.message, exitCode: error.exitCode, ...(error.candidates ? { candidates: error.candidates } : {}) },
  });

/** A command of the inventory group: `--json`, and its own answer to a mistyped line. */
export function inventoryCommand(program: Command, usage: string, description: string): Command {
  const name = usage.split(' ')[0]!;
  return program
    .command(usage)
    .description(description)
    .option('--json', 'Print one JSON object on stdout and nothing else')
    .configureOutput({
      writeOut: (text) => process.stdout.write(text),
      writeErr: (text) => process.stderr.write(text),
      outputError: (text, write) => {
        write(text);
        if (process.argv.includes('--json')) {
          process.stdout.write(`${errorJson(name, new InventoryError('USAGE', text.trim(), INVENTORY_EXIT.UNCLEAR))}\n`);
        }
      },
    });
}

export const keyOption = (command: Command): Command =>
  command.option('--key <key>', 'Idempotency key: repeat it to retry the same change; retry with the lot or thing id, not a name');

export async function execute(name: string, options: CommonOptions, body: (context: Context) => Promise<Outcome>): Promise<void> {
  try {
    const { data, text } = await body({
      client: apiClient(),
      headers: { 'Idempotency-Key': options.key ?? randomUUID() },
      interactive: !options.json && Boolean(process.stdin.isTTY && process.stderr.isTTY),
    });
    process.stdout.write(`${options.json ? JSON.stringify({ ok: true, command: name, ...data }) : text.join('\n')}\n`);
  } catch (error) {
    const failure = toInventoryError(error);
    if (options.json) process.stdout.write(`${errorJson(name, failure)}\n`);
    // `run()` prints the message and takes the exit code from the error.
    throw failure;
  }
}

export const undoCommandFor = (movementId: string) => `${cliName()} undo ${movementId}`;

/** An amount typed on the command line. */
export function amount(text: string, { zero = false }: { zero?: boolean } = {}): number {
  const value = Number(text);
  if (!text.trim() || !Number.isFinite(value) || (zero ? value < 0 : value <= 0)) {
    throw new InventoryError('BAD_QUANTITY', `"${text}" is not ${zero ? 'a number of zero or more' : 'a number above zero'}.`, INVENTORY_EXIT.ERROR);
  }
  return value;
}
