import { APP_NAME } from '@app/shared';
import { createCli } from '@marinoscar/platform-cli';
import { resetCliForTests } from '@marinoscar/platform-cli/testing';
import { getTuiRootMenuSlots, resolveTuiMenuSlot, resolveTuiTheme } from '@marinoscar/platform-cli/tui';
import { describe, expect, it } from 'vitest';

import { APP_CLI_OPTIONS } from './app.js';
import { BRAND_COLORS, SHELF_MARK, TAGLINE, brandBanner, helpBanner, isTopLevelHelp } from './brand.js';

resetCliForTests();
createCli(APP_CLI_OPTIONS);

const ESC = '\u001b[';

describe('the terminal theme', () => {
  it('draws actions in yellow, attention in orange and failures in crimson', () => {
    const theme = resolveTuiTheme({ env: {}, noColor: false });
    expect(theme.primary).toBe(BRAND_COLORS.action);
    expect(theme.warning).toBe(BRAND_COLORS.attention);
    expect(theme.error).toBe(BRAND_COLORS.error);
  });

  it('turns colour off under NO_COLOR and --no-color', () => {
    expect(resolveTuiTheme({ env: { NO_COLOR: '1' } }).primary).toBeUndefined();
    expect(resolveTuiTheme({ env: {}, noColor: true }).banner).toBeUndefined();
  });
});

describe('the banner', () => {
  it('sits on the root menu', () => {
    const lines = resolveTuiMenuSlot(getTuiRootMenuSlots().banner, { loggedIn: false, columns: 80, sectionId: 'root', state: {} });
    expect(lines.join('\n')).toContain(APP_NAME);
  });

  it.each([120, 80, 60, 59, 40, 26, 25, 12])('fits a %i-column terminal', (columns) => {
    for (const line of brandBanner(columns)) expect(line.length).toBeLessThanOrEqual(columns);
  });

  it('drops the tagline, then the mark, as the terminal narrows', () => {
    expect(brandBanner(80).join('\n')).toContain(TAGLINE[0]);
    expect(brandBanner(80).join('\n')).toContain(SHELF_MARK.large[4]);
    expect(brandBanner(40).join('\n')).toContain(SHELF_MARK.small[3]);
    expect(brandBanner(25)).toEqual([`▣ ${APP_NAME}`]);
  });
});

describe('the help banner', () => {
  it('prefixes only the top-level help', () => {
    for (const argv of [['--help'], ['-h'], ['help', '--no-color']]) expect(isTopLevelHelp(argv)).toBe(true);
    for (const argv of [[], ['deploy', '--help']]) expect(isTopLevelHelp(argv)).toBe(false);
  });

  it('is plain text when piped or with colour off', () => {
    expect(helpBanner({ isTTY: false }, {}, ['--help'])).not.toContain(ESC);
    expect(helpBanner({ isTTY: true }, { NO_COLOR: '1' }, ['--help'])).not.toContain(ESC);
    expect(helpBanner({ isTTY: true }, {}, ['--help', '--no-color'])).not.toContain(ESC);
  });

  it('paints the lit place yellow, in 24-bit or 256 colours', () => {
    expect(helpBanner({ isTTY: true }, { COLORTERM: 'truecolor' }, ['--help'])).toContain(`${ESC}38;2;255;208;46m▐███▌`);
    expect(helpBanner({ isTTY: true }, {}, ['--help'])).toMatch(/\u001b\[38;5;\d+m▐███▌/);
  });
});
