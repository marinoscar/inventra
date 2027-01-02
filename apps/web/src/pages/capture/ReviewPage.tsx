// `/capture/:id`: what was found in the photos, to check and add. The server
// holds the state; this chooses the screen for it (review/).
import { useRef } from 'react';
import { Alert, Box, Button, CircularProgress, Paper, Stack, Typography } from '@mui/material';
import { Link as RouterLink, useParams, useSearchParams } from 'react-router-dom';

import type { Capture } from './api';
import { InvoiceReview } from './invoice/InvoiceReview';
import { count, isLarge } from './display';
import { PlaceReview } from './PlaceReview';
import { GroupedItems } from './review/GroupedItems';
import { BoughtOne } from './review/BoughtBefore';
import { ManyItems } from './review/ManyItems';
import { OneByOne } from './review/OneByOne';
import { OneThing } from './review/OneThing';
import { Failed, NothingFound, NothingLeft } from './review/Outcomes';
import { ResultPhoto } from './review/ResultPhoto';
import { SeveralItems } from './review/SeveralItems';
import { action, card, PageHeader, Shell, useIsPhone } from './review/Shell';
import { useCaptureData } from './review/useCaptureData';
import { useReview, type ReviewState } from './review/useReview';
import { Working } from './review/Working';

export function ReviewPage() {
  const { id = '' } = useParams();
  return <Review key={id} id={id} />;
}

function Review({ id }: { id: string }) {
  const { capture, show, load, loadError } = useCaptureData(id);
  if (capture) return <Loaded capture={capture} show={show} />;
  return (
    <Shell>
      {loadError ? (
        <Alert
          severity="error"
          action={
            loadError.gone ? (
              <Button color="inherit" component={RouterLink} to="/capture" sx={action}>
                Capture
              </Button>
            ) : (
              <Button color="inherit" onClick={() => void load()} sx={action}>
                Retry
              </Button>
            )
          }
        >
          {loadError.message}
        </Alert>
      ) : (
        <Box sx={{ display: 'grid', placeItems: 'center', py: 8 }}>
          <CircularProgress aria-label="Loading" />
        </Box>
      )}
    </Shell>
  );
}

function Loaded({ capture, show }: { capture: Capture; show: (capture: Capture) => void }) {
  const r = useReview(capture, show);
  const phone = useIsPhone();
  // In the address, so that Back steps out of them.
  const [params, setParams] = useSearchParams();
  const go = (name: 'review' | 'view', value: string | null) =>
    setParams((old) => {
      const next = new URLSearchParams(old);
      if (value === null) next.delete(name);
      else next.set(name, value);
      return next;
    });

  // Once reviewing, "Try again" on a few photos does not take the list away.
  const reviewing = useRef(false);
  // Once many or some already here, deciding them does not swap the screen.
  const listing = useRef(false);

  if (capture.purpose === 'place') {
    if (capture.status === 'processing') return <LookingAtPlace r={r} />;
    return (
      <Shell>
        <PlaceReview capture={capture} places={r.places} phone={phone} onChange={show} />
      </Shell>
    );
  }

  if (capture.purpose === 'invoice') return <InvoiceReview r={r} />;

  const processing = capture.status === 'processing';
  if (capture.status === 'failed') return <Failed r={r} />;
  const wanted = params.has('review') || reviewing.current;
  reviewing.current = !processing || wanted;
  const undecided = r.open.length + r.here.length + r.bought.length;
  if (processing && (!wanted || undecided === 0)) return <Working r={r} onReview={() => go('review', '1')} />;
  if (capture.proposals.length === 0) return <NothingFound r={r} />;
  if (undecided === 0) return <NothingLeft r={r} />;

  if (r.proposals.length === 1 && r.bought.length === 1) return <BoughtOne r={r} one={r.bought[0]!} />;
  listing.current ||= isLarge(capture) || r.here.length > 0;
  if (listing.current) {
    return params.get('view') === 'one' ? <OneByOne r={r} onBack={() => go('view', null)} /> : <ManyItems r={r} onOneByOne={() => go('view', 'one')} />;
  }
  // One thing found: a filled-in form instead of a list.
  if (r.proposals.length === 1 && r.open.length === 1) return <OneThing r={r} one={r.open[0]!} />;
  // Several photos: the items are shown with theirs. One photo keeps the boxes.
  return capture.photos.length > 1 ? <GroupedItems r={r} /> : <SeveralItems r={r} />;
}

function LookingAtPlace({ r }: { r: ReviewState }) {
  return (
    <Shell>
      <PageHeader title="New place" back="/properties" />
      <Paper variant="outlined" sx={{ ...card, textAlign: 'center', mb: 2 }}>
        <Stack spacing={2} sx={{ alignItems: 'center' }} role="status">
          <CircularProgress aria-label="Working" />
          <Typography variant="h6" component="p">
            Looking at {count(r.capture.photos.length, 'photo', 'photos')}
          </Typography>
          <Typography color="text.secondary">You can leave this screen. It keeps going, and you find it again under To review.</Typography>
        </Stack>
      </Paper>
      <ResultPhoto r={r} />
    </Shell>
  );
}
