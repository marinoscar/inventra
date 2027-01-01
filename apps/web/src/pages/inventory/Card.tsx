import type { ReactNode } from 'react';
import { Divider, Paper, Typography } from '@mui/material';

const card = { p: { xs: 2, sm: 3 }, borderRadius: 3 } as const;

/** A titled section of an item screen. */
export function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Paper variant="outlined" sx={card} component="section" aria-label={title}>
      <Typography variant="h6" component="h2" sx={{ mb: 1.5 }}>
        {title}
      </Typography>
      <Divider />
      {children}
    </Paper>
  );
}
