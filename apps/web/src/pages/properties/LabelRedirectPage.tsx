import { useCallback, useEffect, useState } from 'react';
import { Alert, Box, Button, CircularProgress, Container, Link } from '@mui/material';
import { isPlatformApiError, usePlatformHost } from '@marinoscar/platform-web/core';
import { Link as RouterLink, useNavigate, useParams } from 'react-router-dom';

import { heldPutAway } from '../putaway/scanned';
import { placeByLabel } from './api';
import { errorMessage } from './errors';
import { propertyUrl } from './tree';

/** `/l/:code`, what a printed label holds: look the code up and open its place. */
export function LabelRedirectPage() {
  const { api } = usePlatformHost();
  const { code = '' } = useParams();
  const navigate = useNavigate();
  const [failure, setFailure] = useState<{ notFound: boolean; message: string } | null>(null);

  const open = useCallback(
    async (isCurrent: () => boolean) => {
      setFailure(null);
      try {
        const place = await placeByLabel(api, code);
        // While things are being put away, the label says where.
        const to = heldPutAway() ? `/put-away?place=${place.id}` : propertyUrl(place.propertyId, place.id);
        if (isCurrent()) navigate(to, { replace: true });
      } catch (e) {
        if (isCurrent()) setFailure({ notFound: isPlatformApiError(e) && e.status === 404, message: errorMessage(e) });
      }
    },
    [api, code, navigate],
  );

  useEffect(() => {
    let current = true;
    void open(() => current);
    return () => {
      current = false;
    };
  }, [open]);

  if (!failure) {
    return (
      <Box sx={{ display: 'grid', placeItems: 'center', py: 8 }}>
        <CircularProgress aria-label="Opening the label" />
      </Box>
    );
  }
  return (
    <Container maxWidth="sm" sx={{ py: 4 }}>
      {failure.notFound ? (
        <Alert severity="warning">
          Not found. This label does not open a place in your household. It may have been replaced.{' '}
          <Link component={RouterLink} to="/properties">
            Go to Properties
          </Link>
        </Alert>
      ) : (
        <Alert
          severity="error"
          action={
            <Button color="inherit" onClick={() => void open(() => true)}>
              Retry
            </Button>
          }
        >
          {failure.message}
        </Alert>
      )}
    </Container>
  );
}
