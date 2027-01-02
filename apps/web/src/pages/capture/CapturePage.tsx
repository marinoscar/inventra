import { useCallback, useEffect, useState } from 'react';
import { Alert, Box, Button, Container, Link, Stack, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { usePlatformHost } from '@marinoscar/platform-web/core';
import { Link as RouterLink, useLocation, useNavigate, useSearchParams } from 'react-router-dom';

import { PhotoUploader } from '../../uploads/PhotoUploader';
import type { Evidence } from '../../uploads/useUploadQueue';
import { errorMessage } from '../properties/errors';
import { createCapture, listCaptures, type Capture, type CapturePurpose } from './api';
import { count, isOpen } from './display';
import { takeHandedOver } from './handoff';
import { lastPlaceId, rememberPlace, usePlaces } from './usePlaces';
import { WhereField, type WhereValue } from './WhereField';

/** The most photos one capture takes. */
export const MAX_PHOTOS = 10;

const action = { minHeight: 44 } as const;

const waitingLine = (capture: Capture) => {
  if (capture.purpose === 'place' && capture.status === 'ready') return 'A place to name';
  if (capture.status === 'processing') return 'Being looked at';
  if (capture.status === 'failed') return 'Could not be looked at';
  const open = capture.proposals.filter(isOpen).length;
  return open ? `${count(open, 'thing', 'things')} to check` : 'Nothing found';
};

/** `/capture`: photos and where they go. Nothing is saved to inventory from here. */
export function CapturePage() {
  const { api, viewer } = usePlatformHost();
  const navigate = useNavigate();
  const ai = viewer.isFeatureEnabled('ai');
  const places = usePlaces();
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const canPlace = viewer.hasPermission('places:write');
  const purpose: CapturePurpose = canPlace && params.get('purpose') === 'place' ? 'place' : 'items';
  const isPlace = purpose === 'place';
  // `?place=` is where to start. Things default to the place last used; a new place does not.
  const asked = params.get('place');

  const [things, setThings] = useState<WhereValue>(() => ({ placeId: asked ?? lastPlaceId(), unresolved: false }));
  const [container, setContainer] = useState<WhereValue>(() => ({ placeId: asked, unresolved: false }));
  const where = isPlace ? container : things;
  const setWhere = isPlace ? setContainer : setThings;
  const [files] = useState(() => ({ take: takeHandedOver }));
  const [waiting, setWaiting] = useState<Capture[]>([]);
  const [failure, setFailure] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  // A place that is gone is not offered back.
  const known = places.options.some((option) => option.placeId === where.placeId);
  useEffect(() => {
    if (places.loaded && where.placeId && !known) setWhere({ placeId: null, unresolved: false });
  }, [places.loaded, where.placeId, known, setWhere]);

  const load = useCallback(() => {
    // A help to come back: without it, capturing still works.
    listCaptures(api).then(
      ({ items }) => setWaiting(items.filter((each) => each.status !== 'done')),
      () => undefined,
    );
  }, [api]);
  useEffect(load, [load]);

  const find = async (saved: Evidence[]) => {
    setSending(true);
    setFailure(null);
    try {
      const evidenceIds = [...new Set(saved.map((each) => each.id))];
      if (!isPlace) rememberPlace(where.placeId);
      const capture = await createCapture(api, { evidenceIds, ...(where.placeId ? { placeId: where.placeId } : {}), ...(isPlace ? { purpose } : {}) });
      navigate(`/capture/${capture.id}`, { state: location.state });
    } catch (e) {
      setFailure(errorMessage(e));
      setSending(false);
    }
  };

  return (
    <Container maxWidth="md" sx={{ py: { xs: 2, sm: 4 }, px: { xs: 0, sm: 2 } }}>
      <Typography variant="h4" component="h1">
        Capture
      </Typography>
      <Typography color="text.secondary" sx={{ mb: 3 }}>
        {isPlace
          ? 'Photograph a room, shelf or cabinet with all of it in view. Nothing is saved until you save it.'
          : 'Photograph what you want to add, with the labels in view. Nothing is saved to inventory until you add it.'}
      </Typography>

      {canPlace && (
        <ToggleButtonGroup
          exclusive
          fullWidth
          color="primary"
          aria-label="What is in the photos?"
          value={purpose}
          onChange={(_, next: CapturePurpose | null) => {
            if (next) setParams(next === 'place' ? { purpose: 'place' } : {}, { replace: true, state: location.state });
          }}
          sx={{ mb: 3, maxWidth: 420, '& .MuiToggleButton-root': { minHeight: 44, textTransform: 'none', fontWeight: 700 } }}
        >
          <ToggleButton value="items">Things</ToggleButton>
          <ToggleButton value="place">A place</ToggleButton>
        </ToggleButtonGroup>
      )}

      {failure && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {failure}
        </Alert>
      )}

      {ai || isPlace ? (
        <PhotoUploader
          title="Add photos"
          bare
          maxFiles={MAX_PHOTOS}
          takeFiles={files.take}
          onCancel={() => navigate(isPlace ? '/properties' : '/inventory')}
          primaryAction={{ label: !isPlace ? 'Find what is in them' : ai ? 'Read this place' : 'Continue', onClick: (saved) => void find(saved), disabled: sending || where.unresolved, waitForAll: true }}
        >
          <Box sx={{ mt: 3 }}>
            <WhereField key={purpose} label={isPlace ? 'What is it in? (optional)' : 'Where does it go?'} places={places} value={where} onChange={setWhere} />
          </Box>
        </PhotoUploader>
      ) : (
        <Alert severity="info">
          <Typography sx={{ mb: 1 }}>AI is off, so photos cannot be looked at. You can still add things yourself.</Typography>
          {viewer.hasPermission('inventory:write') && (
            <Button component={RouterLink} to="/inventory/new" variant="contained" sx={action}>
              Add by hand
            </Button>
          )}
        </Alert>
      )}

      {waiting.length > 0 && (
        <Box component="section" aria-labelledby="waiting" sx={{ mt: 4 }}>
          <Typography id="waiting" variant="h6" component="h2" sx={{ mb: 1 }}>
            Waiting for you
          </Typography>
          <Stack component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
            {waiting.map((capture) => (
              <Box component="li" key={capture.id} sx={{ borderTop: 1, borderColor: 'divider' }}>
                <Link
                  component={RouterLink}
                  to={`/capture/${capture.id}`}
                  color="inherit"
                  underline="hover"
                  sx={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', minHeight: 56, py: 1 }}
                >
                  <Typography component="span" sx={{ fontWeight: 700 }}>
                    {count(capture.photos.length, 'photo', 'photos')}
                    {capture.place ? `, ${capture.place.path.join(', ')}` : ''}
                  </Typography>
                  <Typography component="span" variant="body2" color="text.secondary">
                    {waitingLine(capture)}
                  </Typography>
                </Link>
              </Box>
            ))}
          </Stack>
        </Box>
      )}
    </Container>
  );
}
