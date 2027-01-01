import { APP_NAME, APP_TAGLINE, THEME_COLOR } from '@app/shared';
import { Box, Typography } from '@mui/material';

import { BRAND_YELLOW } from '../theme';

/**
 * The mark: a cubby of four places with one lit, the thing you were looking
 * for. The same drawing as `public/favicon.svg`; change both together
 * (docs/branding/README.md).
 */
export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <rect width="64" height="64" rx="15" fill={THEME_COLOR} />
      <rect x="13" y="13" width="17" height="17" rx="4" fill="#ffffff" />
      <rect x="34" y="13" width="17" height="17" rx="4" fill="#ffffff" fillOpacity=".42" />
      <rect x="13" y="34" width="17" height="17" rx="4" fill="#ffffff" fillOpacity=".42" />
      <rect x="34" y="34" width="17" height="17" rx="4" fill={BRAND_YELLOW} />
    </svg>
  );
}

/** The mark and the name, for the top bar. The shell makes it the way home. */
export function BrandLockup() {
  return (
    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 1.25, fontWeight: 800, letterSpacing: '-0.02em' }}>
      <BrandMark />
      {APP_NAME}
    </Box>
  );
}

/** The sign-in page's logo slot. */
export function LoginBrand() {
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1.5, mb: 1, textAlign: 'center' }}>
      <BrandMark size={64} />
      <Typography component="p" variant="h5">
        {APP_NAME}
      </Typography>
      <Typography color="text.secondary">{APP_TAGLINE}</Typography>
    </Box>
  );
}
