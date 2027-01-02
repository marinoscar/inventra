import { createCli } from '@marinoscar/platform-cli';
import { planDeploySteps } from '@marinoscar/platform-cli/deploy';
import { resetCliForTests } from '@marinoscar/platform-cli/testing';
import {
  BUILTIN_TUI_SCREENS,
  buildTuiMenuTree,
  listRegisteredTuiScreens,
  listTuiMenuNodes,
  tuiMenuItemLabel,
  visibleTuiMenuChildren,
} from '@marinoscar/platform-cli/tui';
import { describe, expect, it } from 'vitest';

import { APP_CLI_OPTIONS } from './app.js';
import { LOGGED_OUT_FOOTNOTE } from './menu.js';

resetCliForTests();
const { program } = createCli(APP_CLI_OPTIONS);

const screens = [...BUILTIN_TUI_SCREENS, ...listRegisteredTuiScreens()].map(({ route, order }) => ({ route, order, label: route }));
const tree = buildTuiMenuTree(listTuiMenuNodes(), screens);
const rows = (sectionId: string, loggedIn: boolean) =>
  visibleTuiMenuChildren(sectionId, { loggedIn }, tree).map((node) => tuiMenuItemLabel(node, undefined, { loggedIn }));
const reachable = (loggedIn: boolean, sectionId = 'root'): string[] =>
  visibleTuiMenuChildren(sectionId, { loggedIn }, tree).flatMap((node) => (node.kind === 'entry' ? [node.route] : reachable(loggedIn, node.id)));

describe('the terminal menu', () => {
  it('opens on the server when logged out, because installing comes before logging in', () => {
    expect(rows('root', false)).toEqual(['Server ▸', 'Worker ▸', 'Log in…']);
    expect(reachable(false).sort()).toEqual(['deploy', 'login', 'node', 'status']);
  });

  it('groups everything once logged in', () => {
    expect(rows('root', true)).toEqual(['Server ▸', 'Worker ▸', 'Inventory ▸', 'Developer ▸', 'Account ▸']);
  });

  it('reaches every screen, and lets none fall back to the root', () => {
    expect(new Set(reachable(true))).toEqual(new Set(screens.map(({ route }) => route)));
    expect(tree.entries.filter((entry) => entry.synthesised)).toEqual([]);
  });

  it('keeps the footnote within a 40-column terminal', () => {
    for (const line of LOGGED_OUT_FOOTNOTE) expect(line.length).toBeLessThanOrEqual(36);
  });
});

// What the first deployment and self-update rest on: if a platform upgrade
// drops one of these, this fails before a server does.
describe('deploying and updating', () => {
  it('offers every deploy command', () => {
    const deploy = program.commands.find((command) => command.name() === 'deploy');
    expect(deploy?.commands.map((command) => command.name()).sort()).toEqual(
      ['about', 'certs', 'doctor', 'install', 'list', 'runner', 'status', 'uninstall', 'update'],
    );
    const runner = deploy?.commands.find((command) => command.name() === 'runner');
    expect(runner?.commands.map((command) => command.name()).sort()).toEqual(['install', 'process', 'status', 'uninstall']);
  });

  it.each(['install', 'update'] as const)('%s installs the runner that applies updates from Administration', (pipeline) => {
    expect(planDeploySteps(pipeline).map((step) => step.id)).toContain('update-runner');
  });
});
