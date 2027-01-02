import { CliError, type ExitCode } from '@marinoscar/platform-cli/commands';
import { ApiError } from '@marinoscar/platform-cli/api-client';

/** The inventory commands' own exit codes (apps/cli/README.md, "Exit codes"). */
export const INVENTORY_EXIT = { OK: 0, ERROR: 1, UNCLEAR: 2, SIGNED_OUT: 3, REFUSED: 4 } as const;

/** One of several things a name fits. */
export interface Candidate {
  id: string;
  label: string;
}

export class InventoryError extends CliError {
  readonly exitCode: ExitCode;

  constructor(
    readonly code: string,
    message: string,
    exit: (typeof INVENTORY_EXIT)[keyof typeof INVENTORY_EXIT],
    readonly candidates?: Candidate[],
  ) {
    super(message);
    this.exitCode = exit as ExitCode;
  }
}

export const notFound = (message: string) => new InventoryError('NOT_FOUND', message, INVENTORY_EXIT.UNCLEAR);
export const refused = (code: string, message: string) => new InventoryError(code, message, INVENTORY_EXIT.REFUSED);

/** Several fit: list them with their ids. Nothing was changed. */
export function ambiguous(what: string, candidates: Candidate[]): InventoryError {
  const list = candidates.map((each) => `  ${each.id}  ${each.label}`).join('\n');
  return new InventoryError('AMBIGUOUS', `More than one fits "${what}". Use an id:\n${list}`, INVENTORY_EXIT.UNCLEAR, candidates);
}

const REFUSALS = new Set([403, 409, 422]);

/** Any failure, in the inventory commands' exit codes. */
export function toInventoryError(error: unknown): InventoryError {
  if (error instanceof InventoryError) return error;
  if (error instanceof ApiError) {
    const exit =
      error.status === 401 ? INVENTORY_EXIT.SIGNED_OUT
      : error.status === 404 ? INVENTORY_EXIT.UNCLEAR
      : REFUSALS.has(error.status) ? INVENTORY_EXIT.REFUSED
      : INVENTORY_EXIT.ERROR;
    return new InventoryError(error.code ?? `HTTP_${error.status}`, error.serverMessage, exit);
  }
  return new InventoryError('ERROR', error instanceof Error ? error.message : String(error), INVENTORY_EXIT.ERROR);
}
