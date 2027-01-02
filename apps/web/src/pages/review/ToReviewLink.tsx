// The way to "To review", with how many batches are ready. Nothing waiting: nothing shown.
import { useEffect, useState } from 'react';
import { Button, type ButtonProps } from '@mui/material';
import FactCheckOutlinedIcon from '@mui/icons-material/FactCheckOutlined';
import { usePlatformHost } from '@marinoscar/platform-web/core';
import { Link as RouterLink } from 'react-router-dom';

import { listToReview } from '../capture/api';
import { Tag } from '../capture/Chip';

export function ToReviewLink({ sx, fullWidth }: { sx?: ButtonProps['sx']; fullWidth?: boolean }) {
  const { api, viewer } = usePlatformHost();
  const allowed = viewer.hasPermission('capture:use');
  const [waiting, setWaiting] = useState<{ total: number; ready: number } | null>(null);

  useEffect(() => {
    if (!allowed) return;
    let current = true;
    // A way back: without the answer, the page works the same.
    listToReview(api, 1, 1).then(
      (page) => current && setWaiting({ total: page.total, ready: page.readyCount }),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [api, allowed]);

  if (!waiting?.total) return null;
  return (
    <Button
      component={RouterLink}
      to="/review"
      variant="outlined"
      color="inherit"
      fullWidth={fullWidth}
      startIcon={<FactCheckOutlinedIcon />}
      endIcon={waiting.ready > 0 ? <Tag tone="primary">{`${waiting.ready} ready`}</Tag> : undefined}
      sx={[{ minHeight: 44, borderColor: 'divider' }, ...(Array.isArray(sx) ? sx : [sx])]}
    >
      To review
    </Button>
  );
}
