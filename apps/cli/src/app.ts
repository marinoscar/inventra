import { readFileSync } from 'node:fs';

import { APP_NAME, CLI_NAME, REPO_SLUG } from '@app/shared';
import { githubRawManifest, type CreateCliOptions } from '@marinoscar/platform-cli';

import { BRAND_TUI_MENU_ROOT, BRAND_TUI_THEME, installCommand } from './brand.js';
import { INVENTORY_COMMANDS } from './commands/index.js';
import { APP_TUI_MENU } from './menu.js';
import { INVENTORY_SCREENS } from './tui/screens.js';

/** This CLI's version: apps/cli/package.json, or `0.0.0-unknown` in an unusual install. */
function readVersion(): string {
  try {
    const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version?: string };
    return manifest.version || '0.0.0-unknown';
  } catch {
    return '0.0.0-unknown';
  }
}

/**
 * The CLI is `@marinoscar/platform-cli`, composed with this app's identity
 * (packages/shared/identity.json): the binary name seeds `~/.<name>/` and the
 * `<NAME>_` environment prefix. Add app commands through `extraCommands`.
 */
export const APP_CLI_OPTIONS: CreateCliOptions = {
  identity: { name: CLI_NAME, displayName: `${APP_NAME} CLI`, productName: APP_NAME, repoSlug: REPO_SLUG },
  version: readVersion(),
  extraCommands: INVENTORY_COMMANDS,
  tuiScreens: INVENTORY_SCREENS,
  // Ask's answers are event streams: the server's shared proxy must not buffer them.
  proxy: { streamPaths: ['/api/conversations'] },
  // The brand in the terminal (docs/branding), and the grouped menu.
  tuiTheme: BRAND_TUI_THEME,
  tuiMenuRoot: BRAND_TUI_MENU_ROOT,
  tuiMenu: APP_TUI_MENU,
  // One line after a command when `main` carries a newer CLI: at most one
  // check a day, never in CI or for --json, and silent when offline.
  updateNotice: {
    latestVersion: githubRawManifest({ repo: REPO_SLUG, path: 'apps/cli/package.json' }),
    upgradeHint: installCommand(REPO_SLUG),
  },
};
