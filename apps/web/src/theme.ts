import { BACKGROUND_COLOR, THEME_COLOR } from '@app/shared';
import { createTheme, type Theme } from '@mui/material/styles';
import { createShellTheme } from '@marinoscar/platform-web/shell/headless';
import { withTelemetryTokens } from '@marinoscar/platform-web/telemetry/headless';

/** The brand colour: the mark's lit cell and every main action (docs/branding/README.md). */
export const BRAND_YELLOW = '#ffd02e';

/** Text and icons on BRAND_YELLOW. */
const ON_YELLOW = '#211a00';

/**
 * Inventra's brand tokens (docs/branding/README.md). The light primary and background
 * come from identity.json, so `npm run rename` still recolours the app; the
 * rest lives here, never in the platform packages.
 *
 * Yellow cannot be read as text on white, so the light primary (links, icons,
 * selection) is near-black and only filled buttons are yellow.
 */
export const BRAND = {
  light: {
    primary: THEME_COLOR,
    onPrimary: '#ffffff',
    warning: '#a8430a',
    error: '#c2183c',
    background: BACKGROUND_COLOR,
    surface: '#ffffff',
    text: '#1a1a1a',
    muted: '#5c5c58',
    divider: '#e0e0dc',
  },
  dark: {
    primary: BRAND_YELLOW,
    onPrimary: ON_YELLOW,
    warning: '#ff9466',
    error: '#ff6b81',
    background: '#131313',
    surface: '#1d1d1d',
    text: '#f4f4f2',
    muted: '#b3b3af',
    divider: '#3d3d3d',
  },
} as const;

/** Filled primary controls are yellow in both themes. */
const yellowFill = {
  props: { color: 'primary' as const },
  style: { backgroundColor: BRAND_YELLOW, color: ON_YELLOW, '&:hover': { backgroundColor: '#f2c00f' } },
};

/** Self-hosted (main.tsx imports it), so the app needs no font host. */
const FONT = '"Hanken Grotesk Variable", system-ui, -apple-system, "Segoe UI", sans-serif';

function brandTheme(theme: Theme): Theme {
  const heading = { fontFamily: FONT, fontWeight: 800, letterSpacing: '-0.02em' };
  const text = { fontFamily: FONT };
  return withTelemetryTokens(
    createTheme(theme, {
      components: {
        MuiButton: { styleOverrides: { root: { variants: [{ ...yellowFill, props: { ...yellowFill.props, variant: 'contained' } }] } } },
        MuiFab: { styleOverrides: { root: { variants: [yellowFill] } } },
      },
      typography: {
        fontFamily: FONT,
        h1: heading,
        h2: heading,
        h3: heading,
        h4: heading,
        h5: heading,
        h6: { ...text, fontWeight: 700 },
        subtitle1: text,
        subtitle2: text,
        body1: text,
        body2: text,
        caption: text,
        button: { ...text, fontWeight: 600, textTransform: 'none' },
      },
    }),
  );
}

function shellTheme(mode: 'light' | 'dark'): Theme {
  const t = BRAND[mode];
  return createShellTheme(mode, {
    palette: {
      primary: { main: t.primary, contrastText: t.onPrimary },
      warning: { main: t.warning },
      error: { main: t.error },
      background: { default: t.background, paper: t.surface },
      text: { primary: t.text, secondary: t.muted },
      divider: t.divider,
    },
    extend: brandTheme,
  });
}

/** The app owns its theme: the platform shell's two themes in the Inventra palette. */
export const APP_THEMES = { light: shellTheme('light'), dark: shellTheme('dark') };
