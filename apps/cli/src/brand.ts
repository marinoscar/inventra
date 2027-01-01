import { APP_NAME } from '@app/shared';
import { resolveTuiTheme, type TuiMenuSlotContext, type TuiMenuSlots, type TuiThemeOverrides } from '@marinoscar/platform-cli/tui';

import { ROOT_MENU_FOOTNOTE } from './menu.js';

/**
 * The Inventra brand in the terminal (docs/branding/README.md). Terminals are
 * mostly dark, so the CLI takes the dark theme's colours: yellow is what you
 * can act on, orange needs attention, crimson failed. Green stays the
 * terminal's own, for a passed check. Plain data only: no ink at import (the
 * `tui` conformance suite checks it).
 */
export const BRAND_COLORS = {
  action: '#ffd02e',
  attention: '#ff9466',
  error: '#ff6b81',
  text: '#f4f4f2',
  muted: '#b3b3af',
} as const;

/** `createCli({ tuiTheme })`. Colour still turns off under `NO_COLOR` and `--no-color`. */
export const BRAND_TUI_THEME: TuiThemeOverrides = {
  primary: BRAND_COLORS.action,
  info: BRAND_COLORS.action,
  banner: BRAND_COLORS.text,
  accent: BRAND_COLORS.attention,
  warning: BRAND_COLORS.attention,
  error: BRAND_COLORS.error,
  brand: [BRAND_COLORS.action, BRAND_COLORS.attention],
};

export const TAGLINE = ['Know what you own. Know what happened.', 'Know what needs attention.'] as const;

/** The mark: a shelf of four places, one of them lit. */
export const SHELF_MARK = {
  large: [
    '╭───╮ ╭───╮',
    '│   │ │   │',
    '╰───╯ ╰───╯',
    '╭───╮ ▗▄▄▄▖',
    '│   │ ▐███▌',
    '╰───╯ ▝▀▀▀▘',
  ],
  small: ['╭─╮ ╭─╮', '╰─╯ ╰─╯', '╭─╮ ▄▄▄', '╰─╯ ▀▀▀'],
} as const;

/** Terminal widths (columns) at which the banner changes form. */
export const BANNER_BREAKPOINTS = { full: 60, compact: 26 } as const;

/** The mark beside the name for a terminal `columns` wide: large with the tagline, small, or one line. */
export function brandBanner(columns: number): string[] {
  if (columns >= BANNER_BREAKPOINTS.full) {
    const text = ['', APP_NAME, '', TAGLINE[0], TAGLINE[1], ''];
    return SHELF_MARK.large.map((line, i) => `  ${line}   ${text[i] ?? ''}`.trimEnd());
  }
  if (columns >= BANNER_BREAKPOINTS.compact) {
    return SHELF_MARK.small.map((line, i) => (i === 1 ? `${line}  ${APP_NAME}` : line));
  }
  return [`▣ ${APP_NAME}`];
}

// --- `inventra --help` -------------------------------------------------------

/** Whether `argv` (arguments only) asks for the top-level help, not a command's. */
export function isTopLevelHelp(argv: readonly string[]): boolean {
  const args = argv.filter((arg) => arg !== '--no-color');
  return args.length === 1 && ['--help', '-h', 'help'].includes(args[0] ?? '');
}

export interface BannerOutput {
  isTTY?: boolean | undefined;
  columns?: number | undefined;
}

function colorEnabled(output: BannerOutput, env: NodeJS.ProcessEnv, argv: readonly string[]): boolean {
  return Boolean(output.isTTY) && !env.NO_COLOR && env.TERM !== 'dumb' && !argv.includes('--no-color');
}

/** 24-bit colour where the terminal says it supports it, else the nearest of the 256 colours. */
function paint(text: string, color: string, env: NodeJS.ProcessEnv, bold = false): string {
  const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(color.slice(i, i + 2), 16)) as [number, number, number];
  const level = (value: number) => Math.round((value / 255) * 5);
  const trueColor = env.COLORTERM === 'truecolor' || env.COLORTERM === '24bit';
  const fg = trueColor ? `38;2;${r};${g};${b}` : `38;5;${16 + 36 * level(r) + 6 * level(g) + level(b)}`;
  return `\u001b[${bold ? '1;' : ''}${fg}m${text}\u001b[0m`;
}

/** The empty places muted, the lit one and the name yellow. */
const paintBanner = (lines: readonly string[], env: NodeJS.ProcessEnv): string[] =>
  lines.map((line) =>
    line
      .replace(/[╭╮╰╯─│]+/g, (part) => paint(part, BRAND_COLORS.muted, env))
      .replace(/[▗▄▖▐█▌▝▀▘▣]+/g, (part) => paint(part, BRAND_COLORS.action, env))
      .replace(APP_NAME, paint(APP_NAME, BRAND_COLORS.action, env, true)),
  );

/** The root menu's banner and footnote: `createCli({ tuiMenuRoot })`. Plain whenever the theme draws no colour. */
export const BRAND_TUI_MENU_ROOT: TuiMenuSlots = {
  banner: {
    content: ({ columns }: TuiMenuSlotContext) => {
      const lines = brandBanner(columns);
      return resolveTuiTheme().color ? paintBanner(lines, process.env) : lines;
    },
    color: 'banner',
  },
  footnote: ROOT_MENU_FOOTNOTE,
};

/** The banner above `inventra --help`. */
export function helpBanner(output: BannerOutput, env: NodeJS.ProcessEnv, argv: readonly string[]): string {
  const lines = brandBanner(output.columns ?? 80);
  if (!colorEnabled(output, env, argv)) return `${lines.join('\n')}\n\n`;
  return `${paintBanner(lines, env).join('\n')}\n\n`;
}

/** What to run to install or update this CLI: shown by the update notice. */
export const installCommand = (repoSlug: string): string =>
  `curl -fsSL https://raw.githubusercontent.com/${repoSlug}/main/install.sh | bash`;
