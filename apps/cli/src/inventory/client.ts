import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { cliName, configDirName, configFileName, envVar } from '@marinoscar/platform-cli';
import { ApiClient, resolveApiBaseUrl } from '@marinoscar/platform-cli/api-client';

import { INVENTORY_EXIT, InventoryError } from './errors.js';

/**
 * The login `inventra login` stored, or `<NAME>_SERVER_URL` and `<NAME>_TOKEN`.
 *
 * The platform CLI does not export its credential reader to app commands, so
 * this reads the same two variables and the same file, in the same order.
 */
export function apiClient(env: NodeJS.ProcessEnv = process.env, home: string = homedir()): ApiClient {
  let file: { serverUrl?: unknown; token?: unknown } = {};
  try {
    file = JSON.parse(readFileSync(join(home, configDirName(), configFileName()), 'utf8')) as typeof file;
  } catch {
    // No file, or an unreadable one: the environment may still carry both.
  }
  const pick = (variable: string, stored: unknown) => env[envVar(variable)]?.trim() || (typeof stored === 'string' ? stored : '');
  const serverUrl = pick('SERVER_URL', file.serverUrl);
  const token = pick('TOKEN', file.token);
  if (!serverUrl || !token) {
    throw new InventoryError(
      'NOT_SIGNED_IN',
      `Not logged in. Run \`${cliName()} login\` first, or set ${envVar('SERVER_URL')} and ${envVar('TOKEN')}.`,
      INVENTORY_EXIT.SIGNED_OUT,
    );
  }
  return new ApiClient({ baseUrl: resolveApiBaseUrl(serverUrl), token });
}
