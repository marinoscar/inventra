import { Button } from '@mui/material';
import { getContrastRatio, ThemeProvider } from '@mui/material/styles';
import { render, screen } from '@testing-library/react';

import { APP_THEMES, BRAND, BRAND_YELLOW } from '../theme';

// The palette is yellow, orange and crimson: easy to break legibility with a
// small change, so the pairs people read are pinned at WCAG AA (4.5:1).
describe.each(['light', 'dark'] as const)('the %s theme', (mode) => {
  const t = BRAND[mode];
  it.each([
    ['text', t.text],
    ['secondary text', t.muted],
    ['primary', t.primary],
    ['attention', t.warning],
    ['error', t.error],
  ])('keeps %s readable on the background and on surfaces', (_name, colour) => {
    expect(getContrastRatio(colour, t.background)).toBeGreaterThanOrEqual(4.5);
    expect(getContrastRatio(colour, t.surface)).toBeGreaterThanOrEqual(4.5);
  });

  it('uses the brand palette', () => {
    const { palette } = APP_THEMES[mode];
    expect([palette.primary.main, palette.warning.main, palette.error.main]).toEqual([t.primary, t.warning, t.error]);
    expect(getContrastRatio(t.onPrimary, t.primary)).toBeGreaterThanOrEqual(4.5);
  });

  it('fills the main action with yellow and dark text, and leaves other buttons alone', () => {
    render(
      <ThemeProvider theme={APP_THEMES[mode]}>
        <Button variant="contained">Save</Button>
        <Button variant="contained" color="error">
          Delete
        </Button>
      </ThemeProvider>,
    );
    expect(screen.getByRole('button', { name: 'Save' })).toHaveStyle({ backgroundColor: BRAND_YELLOW, color: '#211a00' });
    expect(screen.getByRole('button', { name: 'Delete' })).not.toHaveStyle({ backgroundColor: BRAND_YELLOW });
  });
});
