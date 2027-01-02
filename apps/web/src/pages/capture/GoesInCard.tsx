// "Everything goes in Garage" / "All go in Garage", with Change
// (phone-place-photos.png, phone-place-review.png).
import type { ReactNode } from 'react';
import { Box, Button, Paper, Typography } from '@mui/material';
import PlaceOutlinedIcon from '@mui/icons-material/PlaceOutlined';

export interface GoesInCardProps {
  title: string;
  detail?: string;
  /** Without it, the place cannot be changed here. */
  onChange?: () => void;
  /** Shown instead of the card's words once the person asked to change. */
  children?: ReactNode;
}

export function GoesInCard({ title, detail, onChange, children }: GoesInCardProps) {
  return (
    <Paper component="section" variant="outlined" aria-label="Where it goes" sx={{ p: 2, borderRadius: 3, mb: 2 }}>
      {children ?? (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          <Box
            aria-hidden
            sx={(theme) => ({
              width: 44,
              height: 44,
              flexShrink: 0,
              display: 'grid',
              placeItems: 'center',
              borderRadius: 2,
              color: 'primary.main',
              bgcolor: `color-mix(in srgb, ${theme.palette.primary.main} 18%, transparent)`,
            })}
          >
            <PlaceOutlinedIcon />
          </Box>
          <Box sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
            <Typography sx={{ fontWeight: 700 }}>{title}</Typography>
            {detail && (
              <Typography variant="body2" color="text.secondary">
                {detail}
              </Typography>
            )}
          </Box>
          {onChange && (
            <Button variant="outlined" color="inherit" onClick={onChange} sx={{ minHeight: 44, flexShrink: 0, borderColor: 'divider' }}>
              Change
            </Button>
          )}
        </Box>
      )}
    </Paper>
  );
}
