// The ends of a capture: it could not be read, nothing was found, or nothing is left.
import { Alert, Button, Stack, Typography } from '@mui/material';
import PhotoCameraOutlinedIcon from '@mui/icons-material/PhotoCameraOutlined';
import { usePlatformHost } from '@marinoscar/platform-web/core';
import { Link as RouterLink } from 'react-router-dom';

import { failureText } from '../display';
import { addedOf, AddedList } from './AddedList';
import { BatchNotices, Notices } from './Notices';
import { AddByHand, LoosePhotos, Mover, Retake } from './parts';
import { ResultPhoto } from './ResultPhoto';
import { action, PageHeader, Shell } from './Shell';
import { setCapturePurpose } from '../api';
import type { ReviewState } from './useReview';

const buttons = { gap: 1.5, flexWrap: 'wrap', mb: 2 } as const;

export function Failed({ r }: { r: ReviewState }) {
  return (
    <Shell>
      <PageHeader title="Capture" />
      <Notices r={r} />
      <Alert severity="error" sx={{ mb: 2 }}>
        {failureText(r.capture.failureCode)} Your photos are kept.
      </Alert>
      <Stack direction="row" useFlexGap sx={buttons}>
        <Button variant="contained" disabled={r.busy} onClick={() => void r.retry()} sx={action}>
          Retry
        </Button>
        <AddByHand r={r} />
        <Retake />
      </Stack>
      <ResultPhoto r={r} />
    </Shell>
  );
}

export function NothingFound({ r }: { r: ReviewState }) {
  return (
    <Shell>
      <PageHeader title={`Nothing found in ${r.capture.photos.length > 1 ? 'these photos' : 'this photo'}`} />
      <Typography color="text.secondary" sx={{ mb: 2 }}>
        Try again with more light or a closer view, or add it by hand.
      </Typography>
      <Notices r={r} />
      <BatchNotices r={r} />
      <Stack direction="row" useFlexGap sx={buttons}>
        <Retake />
        <AddByHand r={r} />
        <ReadAsDocument r={r} />
      </Stack>
      <ResultPhoto r={r} />
    </Shell>
  );
}

/** The person can say what the first look did not: these are a receipt. */
function ReadAsDocument({ r }: { r: ReviewState }) {
  const { api } = usePlatformHost();
  return (
    <Button color="inherit" onClick={() => void setCapturePurpose(api, r.capture.id, 'invoice').then(r.show)} sx={{ minHeight: 44 }}>
      It is a receipt or order
    </Button>
  );
}

export function NothingLeft({ r }: { r: ReviewState }) {
  const { viewer } = usePlatformHost();
  const added = addedOf(r.capture, viewer.userId).length > 0;
  return (
    <Shell>
      <PageHeader title={added ? 'All done' : 'Nothing was added'} subtitle={added ? undefined : 'Everything was set aside.'} />
      <Notices r={r} />
      <BatchNotices r={r} />
      <AddedList r={r} />
      <Stack direction="row" useFlexGap sx={buttons}>
        <Button variant="contained" component={RouterLink} to="/capture" startIcon={<PhotoCameraOutlinedIcon />} sx={action}>
          Capture more
        </Button>
        <Button variant="outlined" color="inherit" component={RouterLink} to="/inventory" sx={action}>
          Inventory
        </Button>
      </Stack>
      <LoosePhotos r={r} />
      <ResultPhoto r={r} />
      <Mover r={r} />
    </Shell>
  );
}
