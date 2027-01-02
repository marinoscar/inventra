// "12 to review" on a place's page: what waits in batches for this place, and
// the way to them (phone-place.png, place-add.png).
import { useEffect, useState } from 'react';
import { Button } from '@mui/material';
import { alpha } from '@mui/material/styles';
import { usePlatformHost } from '@marinoscar/platform-web/core';
import { Link as RouterLink } from 'react-router-dom';

import { listToReview, type ReviewPageData } from '../capture/api';
import { rememberFromPlace } from '../capture/fromPlace';

/** One place rarely has more batches than this waiting. */
const BATCHES = 100;

export function PlaceToReview({ placeId }: { placeId: string }) {
  const { api, viewer } = usePlatformHost();
  const allowed = viewer.hasPermission('capture:use');
  const [waiting, setWaiting] = useState<ReviewPageData | null>(null);

  useEffect(() => {
    setWaiting(null);
    if (!allowed) return;
    let current = true;
    // A way there: without the answer, the place's page works the same.
    listToReview(api, 1, BATCHES, placeId).then(
      (page) => current && setWaiting(page),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [api, allowed, placeId]);

  if (!waiting?.total) return null;
  const things = waiting.items.reduce((sum, batch) => sum + batch.counts.open, 0);
  const only = waiting.total === 1 ? waiting.items[0]! : null;
  return (
    <Button
      component={RouterLink}
      to={only ? `/capture/${only.id}` : `/review?placeId=${encodeURIComponent(placeId)}`}
      // Adding the last of it leads back here.
      onClick={() => waiting.items.forEach((batch) => rememberFromPlace(batch.id))}
      variant="outlined"
      color="inherit"
      sx={(theme) => ({
        minHeight: 44,
        flexShrink: 0,
        borderRadius: 6,
        borderColor: 'transparent',
        fontWeight: 700,
        color: theme.palette.mode === 'dark' ? 'primary.main' : 'text.primary',
        bgcolor: alpha(theme.palette.primary.main, 0.18),
      })}
    >
      {things > 0 ? `${things} to review` : 'Photos being read'}
    </Button>
  );
}
