import { APP_NAME } from '@app/shared';
import type { TuiMenuNode, TuiMenuSlotContext, TuiMenuSlots } from '@marinoscar/platform-cli/tui';

/**
 * The terminal UI's menu: grouped, and different logged in and logged out.
 *
 * Server comes first, because the first thing anyone does with this CLI is
 * install the app on a server, before there is anything to log in to. Entries
 * that need a login are hidden when logged out; the footnote says what logging
 * in adds. `loggedOut` cascades from a section to its entries, so an entry
 * that needs a login opts out with `false`.
 *
 * Every screen the CLI registers is referenced here, or the platform would add
 * it to the root (menu.test.ts pins it). Plain data only: no ink at import.
 */
export const APP_TUI_MENU: readonly TuiMenuNode[] = [
  // --- Server: this deployment -----------------------------------------------
  {
    kind: 'section',
    id: 'server-group',
    label: 'Server',
    order: 10,
    loggedOut: true,
    subtitle: `The ${APP_NAME} server: install it, update it, check it.`,
  },
  {
    kind: 'entry',
    id: 'deploy',
    parent: 'server-group',
    route: 'deploy',
    label: 'Deploy: check, install, update, status',
    order: 10,
    requiresLogin: false,
  },
  {
    kind: 'entry',
    id: 'server-status',
    parent: 'server-group',
    route: 'status',
    label: 'Connection: server, signed-in user, token expiry',
    order: 20,
    requiresLogin: false,
  },

  // --- Worker: background jobs -----------------------------------------------
  {
    kind: 'section',
    id: 'worker-group',
    label: 'Worker',
    order: 20,
    loggedOut: true,
    subtitle: "Background jobs: the server's queue and the machines that run them.",
  },
  { kind: 'entry', id: 'jobs', parent: 'worker-group', route: 'jobs', label: 'Jobs queue', order: 10, loggedOut: false },
  {
    kind: 'entry',
    id: 'worker-node',
    parent: 'worker-group',
    route: 'node',
    label: 'This machine as a worker: dashboard, doctor, logs',
    order: 20,
    requiresLogin: false,
  },

  // --- Inventory: logged in only ---------------------------------------------
  { kind: 'section', id: 'inventory-group', label: 'Inventory', order: 25, subtitle: 'What you own and where it is.' },
  { kind: 'entry', id: 'find', parent: 'inventory-group', route: 'find', label: 'Find', ellipsis: true, order: 10 },
  { kind: 'entry', id: 'places', parent: 'inventory-group', route: 'places', label: 'Places', order: 20 },

  // --- Developer: logged in only ---------------------------------------------
  { kind: 'section', id: 'developer-group', label: 'Developer', order: 30, subtitle: 'Call the API by hand.' },
  { kind: 'entry', id: 'invoke', parent: 'developer-group', route: 'invoke', label: 'Call an API endpoint', ellipsis: true, order: 10 },

  // --- Account: one line logged out, a group logged in -------------------------
  {
    kind: 'entry',
    id: 'login',
    route: 'login',
    label: 'Log in',
    ellipsis: true,
    order: 40,
    loggedOut: true,
    hideWhenLoggedIn: true,
    requiresLogin: false,
  },
  { kind: 'section', id: 'account-group', label: 'Account', order: 50, subtitle: 'Who this CLI acts as.' },
  { kind: 'entry', id: 'switch-account', parent: 'account-group', route: 'login', label: 'Switch account or server', ellipsis: true, order: 10 },
  { kind: 'entry', id: 'logout', parent: 'account-group', route: 'logout', label: 'Log out', order: 20 },
];

/** Under the root menu when logged out. Short lines: the menu truncates, never wraps. */
export const LOGGED_OUT_FOOTNOTE = ['New server? Server, then Deploy.', 'Already running? Log in.'] as const;

export const ROOT_MENU_FOOTNOTE: NonNullable<TuiMenuSlots['footnote']> = {
  content: ({ loggedIn }: TuiMenuSlotContext) => (loggedIn ? undefined : LOGGED_OUT_FOOTNOTE),
  color: 'dim',
};
