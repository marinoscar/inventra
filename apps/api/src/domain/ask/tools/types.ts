import { ForbiddenException, HttpException, Logger } from '@nestjs/common';
import type { Principal } from '@marinoscar/platform-api/core';
import { PERMISSIONS_KEY } from '@marinoscar/platform-api/identity';
import type { z } from 'zod';

/** `read` answers, `propose` changes no inventory, `move` is the one direct write. */
export type ToolEffect = 'read' | 'propose' | 'move';

/** What the request gives a tool. None of it is ever an argument the model chooses. */
export interface ToolRequest {
  via: 'ask' | 'mcp';
  /**
   * What the person typed in this turn, and nothing else: no text of a file,
   * record or web page. Over MCP it is what the assistant says the person
   * typed (`said`), and absent when it gives nothing.
   */
  message?: { id: string; text: string };
  /** The uploads the person attached to this message, in order. */
  attachments?: readonly { storageObjectId: string }[];
}

export interface ToolError {
  error: string;
  message: string;
}

export interface AskTool {
  readonly name: string;
  readonly description: string;
  readonly effect: ToolEffect;
  /** All of them are needed: the ones of the API route the tool stands in for. */
  readonly permission: readonly string[];
  readonly parameters: z.ZodType;
  execute(principal: Principal, args: unknown, request: ToolRequest): Promise<unknown>;
}

/** What `@Auth({ permissions })` declares on a controller's method. */
export function routePermissions<C>(controller: { prototype: C }, method: keyof C & string): string[] {
  const declared = Reflect.getMetadata(PERMISSIONS_KEY, controller.prototype[method] as object) as string[] | undefined;
  if (!declared?.length) throw new Error(`No permissions are declared on ${method}`);
  return declared;
}

/** The rule of the API's permissions guard: every one of them. */
export function assertAllowed(principal: Principal, permissions: readonly string[]): void {
  const missing = permissions.filter((permission) => !principal.permissions.includes(permission));
  if (missing.length) throw new ForbiddenException(`Missing permissions: ${missing.join(', ')}`);
}

export const MAX_ROWS = 20;

/** At most 20 rows; `more` says some were left out. */
export function cut<T>(rows: readonly T[], more = false): { rows: T[]; more: boolean } {
  return { rows: rows.slice(0, MAX_ROWS), more: more || rows.length > MAX_ROWS };
}

const logger = new Logger('AskTools');

function toError(error: unknown): ToolError {
  if (error instanceof HttpException) {
    const body = error.getResponse() as string | { code?: string; message?: string | string[] };
    const code = typeof body === 'object' ? body.code : undefined;
    const message = typeof body === 'object' ? body.message : body;
    return { error: code ?? `HTTP_${error.getStatus()}`, message: [message ?? error.message].flat().join('; ') };
  }
  // The name and code only: a message can quote what the household typed or keeps.
  const { name, code } = (error ?? {}) as { name?: unknown; code?: unknown };
  logger.error(['Tool failed', name, code].filter((part) => typeof part === 'string').join(' '));
  return { error: 'TOOL_FAILED', message: 'That could not be done.' };
}

/** A tool: checks the permission and the arguments first, and answers errors as `{ error, message }`. */
export function askTool<P extends z.ZodType>(definition: {
  name: string;
  description: string;
  effect: ToolEffect;
  permission: readonly string[];
  parameters: P;
  run(principal: Principal, args: z.output<P>, request: ToolRequest): Promise<unknown>;
}): AskTool {
  const { run, ...tool } = definition;
  return {
    ...tool,
    async execute(principal, args, request) {
      try {
        assertAllowed(principal, tool.permission);
        const parsed = tool.parameters.safeParse(args);
        if (!parsed.success) {
          const message = parsed.error.issues.map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`).join('; ');
          return { error: 'INVALID_ARGUMENTS', message };
        }
        return await run(principal, parsed.data as z.output<P>, request);
      } catch (error) {
        return toError(error);
      }
    },
  };
}
