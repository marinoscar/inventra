import type { ReactNode } from 'react';
import { Box, Paper, Typography } from '@mui/material';
import { Link as RouterLink } from 'react-router-dom';

import type { PictureData } from './api';
import { Picture } from './Picture';

export interface PictureCard {
  id: string;
  href: string;
  title: string;
  subtitle: ReactNode;
  /** The headline on the right: how many. */
  side: ReactNode;
  picture: PictureData | null | undefined;
  categoryId: string | null;
}

/** Things as their pictures, each card a link. One column on a phone, as many as fit elsewhere. */
export function PictureGrid({ label, cards }: { label: string; cards: PictureCard[] }) {
  return (
    <Box
      component="ul"
      aria-label={label}
      sx={{ listStyle: 'none', m: 0, p: 0, display: 'grid', gap: { xs: 2, md: 3 }, gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 280px), 1fr))' }}
    >
      {cards.map((card) => (
        <Paper
          key={card.id}
          component="li"
          variant="outlined"
          sx={{ position: 'relative', overflow: 'hidden', borderRadius: 3, '&:focus-within': { outline: 2, outlineStyle: 'solid', outlineColor: 'primary.main' } }}
        >
          <Picture picture={card.picture} alt={card.title} use="card" categoryId={card.categoryId} />
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, px: 2, py: 1.75 }}>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              {/* The link covers the whole card, so the picture opens the item too. */}
              <Box
                component={RouterLink}
                to={card.href}
                sx={{ color: 'text.primary', fontWeight: 700, textDecoration: 'none', overflowWrap: 'anywhere', '&::after': { content: '""', position: 'absolute', inset: 0, zIndex: 1 } }}
              >
                {card.title}
              </Box>
              <Typography variant="body2" color="text.secondary">
                {card.subtitle}
              </Typography>
            </Box>
            <Typography component="div" variant="h6">
              {card.side}
            </Typography>
          </Box>
        </Paper>
      ))}
    </Box>
  );
}
