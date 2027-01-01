import { BACKGROUND_COLOR, THEME_COLOR } from '@app/shared';
import { createTheme, type Theme } from '@mui/material/styles';
import { createShellTheme } from '@marinoscar/platform-web/shell/headless';
import { withTelemetryTokens } from '@marinoscar/platform-web/telemetry/headless';

/**
 * The mark's lit cell, and the one colour that means "needs a person". Never
 * use it as decoration (docs/BRAND.md).
 */
export const ATTENTION_COLOR = '#f2c14e';

/**
 * Inventra's brand tokens (docs/BRAND.md). The light primary and background
 * come from identity.json, so `npm run rename` still recolours the app; the
 * rest lives here, never in the platform packages.
 */
export const BRAND = {
  light: {
    primary: THEME_COLOR,
    onPrimary: '#ffffff',
    warning: '#8a5a00',
    background: BACKGROUND_COLOR,
    surface: '#ffffff',
    text: '#10201d',
    muted: '#4d625d',
    divider: '#d9e4e1',
  },
  dark: {
    primary: '#4fd0bf',
    onPrimary: '#06201d',
    warning: ATTENTION_COLOR,
    background: '#0c1413',
    surface: '#14201e',
    text: '#e9f3f0',
    muted: '#a0b5b0',
    divider: '#2a3d39',
  },
} as const;

/** Self-hosted (main.tsx imports it), so the app needs no font host. */
const FONT = '"Hanken Grotesk Variable", system-ui, -apple-system, "Segoe UI", sans-serif';

function brandTypography(theme: Theme): Theme {
  const heading = { fontFamily: FONT, fontWeight: 800, letterSpacing: '-0.02em' };
  const text = { fontFamily: FONT };
  return withTelemetryTokens(
    createTheme(theme, {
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
      background: { default: t.background, paper: t.surface },
      text: { primary: t.text, secondary: t.muted },
      divider: t.divider,
    },
    extend: brandTypography,
  });
}

/** The app owns its theme: the platform shell's two themes in the Inventra palette. */
export const APP_THEMES = { light: shellTheme('light'), dark: shellTheme('dark') };
