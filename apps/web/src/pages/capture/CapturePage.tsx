import { useCallback, useEffect, useState } from 'react';
import { Alert, Box, Button, Container, IconButton, Link, Stack, Typography, useMediaQuery, useTheme } from '@mui/material';
import ArrowBackIosNewIcon from '@mui/icons-material/ArrowBackIosNew';
import { usePlatformHost } from '@marinoscar/platform-web/core';
import { Link as RouterLink, useLocation, useNavigate, useSearchParams } from 'react-router-dom';

import { PhotoUploader } from '../../uploads/PhotoUploader';
import type { Evidence } from '../../uploads/useUploadQueue';
import { errorMessage } from '../properties/errors';
import { createCapture, listOpenCaptures, type Capture, type CapturePurpose, type CaptureSubject } from './api';
import { count, isOpen } from './display';
import { takeHandedOver } from './handoff';
import { SubjectChoice } from './SubjectChoice';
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
  const [subject, setSubject] = useState<CaptureSubject>('several');
  const theme = useTheme();
  const phone = useMediaQuery(theme.breakpoints.down('sm'));

  // A place that is gone is not offered back.
  const known = places.options.some((option) => option.placeId === where.placeId);
  useEffect(() => {
    if (places.loaded && where.placeId && !known) setWhere({ placeId: null, unresolved: false });
  }, [places.loaded, where.placeId, known, setWhere]);

  const load = useCallback(() => {
    // A help to come back: without it, capturing still works.
    listOpenCaptures(api).then(
      ({ items }) => setWaiting(items),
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
      const capture = await createCapture(api, { evidenceIds, ...(where.placeId ? { placeId: where.placeId } : {}), ...(isPlace ? { purpose } : { subject }) });
      navigate(`/capture/${capture.id}`, { state: location.state });
    } catch (e) {
      setFailure(errorMessage(e));
      setSending(false);
    }
  };

  const choice = isPlace ? 'place' : subject;
  const header = (back: () => void) => (
    <>
      <Stack direction="row" sx={{ alignItems: 'center', gap: 0.5, mb: 2 }}>
        {phone && (
          <IconButton aria-label="Back" onClick={back} sx={{ width: 44, height: 44, ml: -1 }}>
            <ArrowBackIosNewIcon fontSize="small" />
          </IconButton>
        )}
        <Typography variant="h4" component="h1" sx={{ fontSize: { xs: '1.35rem', sm: '2.125rem' } }}>
          Add from photos
        </Typography>
      </Stack>
      {!phone && (
        <Typography color="text.secondary" sx={{ mb: 3 }}>
          Nothing is saved to inventory until you add it.
        </Typography>
      )}
      <SubjectChoice
        value={choice}
        withPlace={canPlace}
        onChange={(next) => {
          if (next !== 'place') setSubject(next);
          if ((next === 'place') !== isPlace) setParams(next === 'place' ? { purpose: 'place' } : {}, { replace: true, state: location.state });
        }}
      />
      {failure && (
        <Alert severity="error" sx={{ mt: 2 }}>
          {failure}
        </Alert>
      )}
    </>
  );
  const leave = () => navigate(isPlace ? '/properties' : '/inventory');

  return (
    <Container maxWidth="sm" sx={{ py: { xs: 0, sm: 4 }, px: { xs: 0, sm: 2 } }}>
      {ai || isPlace ? (
        <PhotoUploader
          title="Add photos"
          compact={{ header }}
          maxFiles={MAX_PHOTOS}
          takeFiles={files.take}
          onCancel={leave}
          primaryAction={{ label: !isPlace ? 'Find details' : ai ? 'Read this place' : 'Continue', onClick: (saved) => void find(saved), disabled: sending || where.unresolved, waitForAll: true }}
        >
          <Box sx={{ mt: 2 }}>
            <WhereField key={purpose} label={isPlace ? 'What is it in? (optional)' : subject === 'one' ? 'Where does it go? (optional)' : 'Where do they go? (optional)'} places={places} value={where} onChange={setWhere} />
          </Box>
        </PhotoUploader>
      ) : (
        <>
          {header(leave)}
          <Alert severity="info" sx={{ mt: 2 }}>
            <Typography sx={{ mb: 1 }}>AI is off, so photos cannot be looked at. You can still add things yourself.</Typography>
            {viewer.hasPermission('inventory:write') && (
              <Button component={RouterLink} to="/inventory/new" variant="contained" sx={action}>
                Add by hand
              </Button>
            )}
          </Alert>
        </>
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
