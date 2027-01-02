import { useEffect, useState } from 'react';
import { Alert, Box, Button, Checkbox, Container, FormControlLabel, IconButton, Stack, Typography, useMediaQuery, useTheme } from '@mui/material';
import ArrowBackIosNewIcon from '@mui/icons-material/ArrowBackIosNew';
import { MAX_MODEL_PHOTOS, MAX_PHOTOS } from '@app/shared';
import { usePlatformHost } from '@marinoscar/platform-web/core';
import { Link as RouterLink, useLocation, useNavigate, useSearchParams } from 'react-router-dom';

import { PhotoUploader } from '../../uploads/PhotoUploader';
import type { Evidence } from '../../uploads/useUploadQueue';
import { errorMessage } from '../properties/errors';
import { ToReviewLink } from '../review/ToReviewLink';
import { createCapture, type CapturePurpose, type CaptureSubject } from './api';
import { rememberFromPlace } from './fromPlace';
import { GoesInCard } from './GoesInCard';
import { takeHandedOver } from './handoff';
import { takeShared } from './shared';
import { SubjectChoice } from './SubjectChoice';
import { lastPlaceId, rememberPlace, usePlaces } from './usePlaces';
import { WhereField, type WhereValue } from './WhereField';

const action = { minHeight: 44 } as const;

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
  /** Things begun from a place: it is said, not asked, until the person wants to change it. */
  const [changing, setChanging] = useState(false);
  const where = isPlace ? container : things;
  const setWhere = isPlace ? setContainer : setThings;
  // Shared from another app (the installed app's share menu): waited for before the uploader asks.
  const [files, setFiles] = useState(() => (params.has('shared') ? null : { take: takeHandedOver }));
  useEffect(() => {
    if (files) return;
    let stopped = false;
    void takeShared().then((shared) => !stopped && setFiles({ take: () => shared.splice(0) }));
    return () => {
      stopped = true;
    };
  }, [files]);
  const [failure, setFailure] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [lookUp, setLookUp] = useState(true);
  const [subject, setSubject] = useState<CaptureSubject>('several');
  const theme = useTheme();
  const phone = useMediaQuery(theme.breakpoints.down('sm'));

  // A place that is gone is not offered back.
  const known = places.options.some((option) => option.placeId === where.placeId);
  useEffect(() => {
    if (places.loaded && where.placeId && !known) setWhere({ placeId: null, unresolved: false });
  }, [places.loaded, where.placeId, known, setWhere]);

  const find = async (saved: Evidence[]) => {
    setSending(true);
    setFailure(null);
    try {
      const evidenceIds = [...new Set(saved.map((each) => each.id))];
      if (!isPlace) rememberPlace(where.placeId);
      const capture = await createCapture(api, {
        evidenceIds,
        ...(where.placeId ? { placeId: where.placeId } : {}),
        // Without AI only a document is worth keeping: it is stored and the purchase typed.
        ...(isPlace ? { purpose } : ai ? { subject, ...(lookUp ? {} : { lookUp }) } : { purpose: 'invoice' as const }),
        ...(!isPlace && asked ? { placeFromHere: true } : {}),
      });
      if (!isPlace && asked) rememberFromPlace(capture.id);
      navigate(`/capture/${capture.id}`, { state: location.state });
    } catch (e) {
      setFailure(errorMessage(e));
      setSending(false);
    }
  };

  const choice = isPlace ? 'place' : subject;
  const target = !isPlace && asked ? places.options.find((option) => option.placeId === where.placeId) : undefined;
  const goesIn = target && !changing && !where.unresolved;
  // Nothing is asked while the place from the address is still being named.
  const naming = !isPlace && asked !== null && !places.loaded && !places.error;
  const header = (back: () => void) => (
    <>
      <Stack direction="row" sx={{ alignItems: 'center', gap: 0.5, mb: 2 }}>
        {phone && (
          <IconButton aria-label="Back" onClick={back} sx={{ width: 44, height: 44, ml: -1 }}>
            <ArrowBackIosNewIcon fontSize="small" />
          </IconButton>
        )}
        <Typography variant="h4" component="h1" sx={{ fontSize: { xs: '1.35rem', sm: '2.125rem' } }}>
          {target ? `Add to ${target.name}` : 'Add from photos'}
        </Typography>
      </Stack>
      {!phone && (
        <Typography color="text.secondary" sx={{ mb: 3 }}>
          Nothing is saved to inventory until you add it.
        </Typography>
      )}
      {goesIn && (
        <GoesInCard title={`Everything goes in ${target.name}`} detail={`${target.propertyName}. You can change any item later`} onChange={() => setChanging(true)} />
      )}
      <SubjectChoice
        value={choice}
        withPlace={canPlace}
        onChange={(next) => {
          if (next !== 'place') setSubject(next);
          if ((next === 'place') !== isPlace) setParams({ ...(next === 'place' ? { purpose: 'place' } : {}), ...(asked ? { place: asked } : {}) }, { replace: true, state: location.state });
        }}
      />
      {ai && !isPlace && (
        <FormControlLabel
          control={<Checkbox checked={lookUp} onChange={(event) => setLookUp(event.target.checked)} />}
          label="Look these up on the web"
          sx={{ minHeight: 44 }}
        />
      )}
      {(choice === 'one' || choice === 'place') && (
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
          Inventra reads the first {MAX_MODEL_PHOTOS} photos. The others are kept with {choice === 'one' ? 'the item' : 'the place'}.
        </Typography>
      )}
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
      {!ai && !isPlace && (
        <Alert severity="info" sx={{ mb: 2 }}>
          <Typography sx={{ mb: 1 }}>AI is off, so photos cannot be looked at. A receipt is still kept, and you can type it. You can also add things yourself.</Typography>
          {viewer.hasPermission('inventory:write') && (
            <Button component={RouterLink} to="/inventory/new" variant="contained" sx={action}>
              Add by hand
            </Button>
          )}
        </Alert>
      )}
      {files && (
          <PhotoUploader
            title="Add photos"
            allowDocuments={!isPlace}
          noun="photos"
            documentKind="invoice"
            compact={{ header }}
            maxFiles={MAX_PHOTOS}
            takeFiles={files.take}
            onCancel={leave}
            primaryAction={{ label: !isPlace ? (!ai ? 'Keep the receipt' : target ? 'Find what is in them' : 'Find details') : ai ? 'Read this place' : 'Continue', onClick: (saved) => void find(saved), disabled: sending || where.unresolved, waitForAll: true }}
          >
            {!goesIn && !naming && (
              <Box sx={{ mt: 2 }}>
                <WhereField key={purpose} label={isPlace ? 'What is it in? (optional)' : subject === 'one' ? 'Where does it go? (optional)' : 'Where do they go? (optional)'} places={places} value={where} onChange={setWhere} />
              </Box>
            )}
          </PhotoUploader>
      )}

      <ToReviewLink fullWidth sx={{ mt: 3, mb: 2, minHeight: 52, borderRadius: '14px' }} />
    </Container>
  );
}
