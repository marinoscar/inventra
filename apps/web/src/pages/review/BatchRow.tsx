// One batch: a link to it, and for one that needs a hand, what can be done.
import { Box, Button, LinearProgress, Link, Stack, Typography } from '@mui/material';
import { alpha } from '@mui/material/styles';
import PhotoCameraOutlinedIcon from '@mui/icons-material/PhotoCameraOutlined';
import { Link as RouterLink } from 'react-router-dom';

import { Picture } from '../../pictures/Picture';
import type { ReviewBatch } from '../capture/api';
import { Tag } from '../capture/Chip';
import { isLimit } from '../capture/display';
import { lineOf, titleOf } from './words';

const action = { minHeight: 44, borderColor: 'divider' } as const;

export interface BatchRowProps {
  batch: ReviewBatch;
  busy: boolean;
  onRetry: (batch: ReviewBatch) => void;
  onDismiss: (batch: ReviewBatch) => void;
}

export function BatchRow({ batch, busy, onRetry, onDismiss }: BatchRowProps) {
  const title = titleOf(batch);
  const stuck = batch.section === 'needs_hand';
  const { donePhotos, totalPhotos } = batch.progress;
  const retake = batch.place ? `/capture?place=${encodeURIComponent(batch.place.id)}` : '/capture';
  return (
    <Box component="li" sx={{ borderTop: 1, borderColor: 'divider', py: 1.5, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5 }}>
      <Link
        component={RouterLink}
        to={`/capture/${batch.id}`}
        color="inherit"
        underline="none"
        sx={{ flex: '1 1 240px', minWidth: 0, display: 'flex', alignItems: 'center', gap: 2, minHeight: 64, borderRadius: 2, '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main' } }}
      >
        <Box aria-hidden sx={{ flexShrink: 0 }}>
          {stuck ? (
            <Box sx={(theme) => ({ width: 64, height: 64, borderRadius: '14px', display: 'grid', placeItems: 'center', color: 'warning.main', bgcolor: alpha(theme.palette.warning.main, 0.18) })}>
              <PhotoCameraOutlinedIcon />
            </Box>
          ) : (
            <Picture picture={batch.cover} alt="" use="list" retry={false} />
          )}
        </Box>
        <Box sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
          <Typography sx={{ fontWeight: 700 }}>{title}</Typography>
          <Typography variant="body2" color="text.secondary">
            {lineOf(batch)}
          </Typography>
          {batch.section === 'working' && !batch.waiting && (
            <LinearProgress
              variant="determinate"
              value={totalPhotos ? Math.round((100 * donePhotos) / totalPhotos) : 0}
              aria-label={`Progress of ${title}`}
              sx={{ mt: 1, height: 8, borderRadius: 4, bgcolor: 'action.selected' }}
            />
          )}
        </Box>
        {batch.section === 'ready' && <Tag tone="primary">Ready</Tag>}
      </Link>
      {stuck && (
        <Stack direction="row" useFlexGap sx={{ gap: 1, flexWrap: 'wrap', ml: 'auto' }}>
          <Button variant="outlined" color="inherit" component={RouterLink} to={retake} sx={action}>
            Retake
          </Button>
          <Button variant="outlined" color="inherit" disabled={busy} aria-label={`${isLimit(batch.failed?.code ?? null) ? 'Try the rest again' : 'Try again'}: ${title}`} onClick={() => onRetry(batch)} sx={action}>
            {isLimit(batch.failed?.code ?? null) ? 'Try the rest again' : 'Try again'}
          </Button>
          <Button color="inherit" disabled={busy} aria-label={`Dismiss: ${title}`} onClick={() => onDismiss(batch)} sx={{ minHeight: 44 }}>
            Dismiss
          </Button>
        </Stack>
      )}
    </Box>
  );
}
