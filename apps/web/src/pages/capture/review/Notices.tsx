// What was just done or refused, and what the person should know about the batch.
import { BoughtSection } from './BoughtBefore';
import { Alert, Box, Button, Stack } from '@mui/material';

import { count, failureText, isLimit, isWorking } from '../display';
import { action } from './Shell';
import { Retake } from './parts';
import type { ReviewState } from './useReview';

export function Notices({ r }: { r: ReviewState }) {
  const { capture } = r;
  // The photos look like a place: the person may record them as one instead.
  const offerPlace =
    capture.purpose === 'items' &&
    capture.suggestedPurpose === 'place' &&
    r.canPlace &&
    !capture.accepts.some((accept) => !accept.undoneAt);
  return (
    <Box sx={{ mb: r.failure || r.notice || offerPlace ? 2 : 0 }}>
      {offerPlace && (
        <Alert
          severity="info"
          sx={{ mb: r.failure || r.notice ? 2 : 0, flexWrap: 'wrap' }}
          action={
            <Button color="inherit" variant="outlined" disabled={r.busy} onClick={() => void r.recordAsPlace()} sx={action}>
              Record this as a place
            </Button>
          }
        >
          This looks like a room or a piece of storage.
        </Alert>
      )}
      {r.failure && <Alert severity="error">{r.failure}</Alert>}
      <Box role="status">
        {r.notice && (
          <Alert severity="success" icon={false} role="presentation">
            {r.notice}
          </Alert>
        )}
      </Box>
    </Box>
  );
}

/** Photos that could not be read, things that did not fit, and reading still going on. */
export function BatchNotices({ r }: { r: ReviewState }) {
  const { capture } = r;
  const failed = capture.groups.filter((each) => each.status === 'failed');
  const photos = failed.reduce((sum, each) => sum + each.photoIds.length, 0);
  const code = failed[0]?.failureCode ?? null;
  const { donePhotos, totalPhotos } = capture.progress;
  return (
    <>
      <BoughtSection r={r} />
      {isWorking(capture) && (
        <Alert severity="info" role="status" sx={{ mb: 2 }}>
          Still looking: {donePhotos} of {totalPhotos} photos done. More may appear.
        </Alert>
      )}
      {failed.length > 0 && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          {count(photos, 'photo', 'photos')} could not be read. {failureText(code)} Your photos are kept.
          <Stack direction="row" useFlexGap sx={{ gap: 1.5, flexWrap: 'wrap', mt: 1.5 }}>
            <Button variant="outlined" color="inherit" disabled={r.busy} onClick={() => void r.retry()} sx={action}>
              {isLimit(code) ? 'Try the rest again' : 'Try again'}
            </Button>
            <Retake />
            <Button color="inherit" disabled={r.busy} onClick={() => void r.dismissFailed()} sx={action}>
              Dismiss
            </Button>
          </Stack>
        </Alert>
      )}
      {capture.notShown > 0 && (
        <Alert severity="info" sx={{ mb: 2 }}>
          {count(capture.notShown, 'more thing was', 'more things were')} seen than one capture can hold. Photograph them again on their own.
        </Alert>
      )}
    </>
  );
}
