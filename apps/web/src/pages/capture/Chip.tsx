import { Box } from '@mui/material';
import { alpha } from '@mui/material/styles';

import type { Tone } from './display';

/** Yellow says what is known, orange what needs the person; words, never colour alone. */
export function Tag({ tone, children }: { tone: Tone; children: string }) {
  return (
    <Box
      component="span"
      sx={(theme) => {
        const color = tone === 'neutral' ? theme.palette.text.secondary : theme.palette[tone].main;
        const yellowOnLight = tone === 'primary' && theme.palette.mode === 'light';
        return {
          display: 'inline-block',
          px: 1.25,
          py: 0.5,
          borderRadius: 5,
          typography: 'caption',
          fontWeight: 700,
          whiteSpace: 'nowrap',
          color: yellowOnLight ? theme.palette.text.primary : color,
          bgcolor: alpha(yellowOnLight ? '#ffd02e' : color, yellowOnLight ? 0.35 : 0.18),
        };
      }}
    >
      {children}
    </Box>
  );
}
