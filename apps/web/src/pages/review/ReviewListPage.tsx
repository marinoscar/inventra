// `/review`: what waits for the person, one entry per batch (phone-to-review.png).
// The server decides the order, the section and the page.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, CircularProgress, Container, Pagination, Stack, Typography } from '@mui/material';
import PhotoCameraOutlinedIcon from '@mui/icons-material/PhotoCameraOutlined';
import { usePlatformHost } from '@marinoscar/platform-web/core';
import { Link as RouterLink, useSearchParams } from 'react-router-dom';

import { dismissFailed, listToReview, retryCapture, type ReviewBatch, type ReviewPageData, type ReviewSection } from '../capture/api';
import { PageHeader } from '../capture/review/Shell';
import { errorMessage } from '../properties/errors';
import { BatchRow } from './BatchRow';
import { stillReading } from './words';

const SECTIONS: Array<{ id: ReviewSection; title: string }> = [
  { id: 'ready', title: 'Ready for you' },
  { id: 'working', title: 'Still working' },
  { id: 'needs_hand', title: 'Needs a hand' },
];
const POLL_MS = 5000;

export function ReviewListPage() {
  const { api } = usePlatformHost();
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Math.trunc(Number(params.get('page'))) || 1);
  /** Opened from a place: only the batches for it. */
  const placeId = params.get('placeId') ?? undefined;
  const toPage = useCallback(
    (next: number) => setParams({ ...(placeId ? { placeId } : {}), ...(next > 1 ? { page: String(next) } : {}) }),
    [placeId, setParams],
  );
  const [data, setData] = useState<ReviewPageData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Only the answer to the latest question is shown: an older one may arrive after it.
  const asked = useRef(0);
  const load = useCallback(() => {
    const mine = (asked.current += 1);
    return listToReview(api, page, 20, placeId).then(
      (next) => {
        if (mine !== asked.current) return;
        setData(next);
        setError(null);
      },
      (e: unknown) => {
        if (mine === asked.current) setError(errorMessage(e));
      },
    );
  }, [api, page, placeId]);
  useEffect(() => {
    void load();
  }, [load]);

  // While something is being read, ask again.
  const working = Boolean(data?.items.some(stillReading));
  useEffect(() => {
    if (!working) return;
    const timer = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(timer);
  }, [working, load]);

  // The last batch of the last page left: step back.
  useEffect(() => {
    if (data && data.items.length === 0 && page > 1) setParams({ ...(placeId ? { placeId } : {}), ...(page > 2 ? { page: String(page - 1) } : {}) }, { replace: true });
  }, [data, page, placeId, setParams]);

  const act = async (work: (batch: ReviewBatch) => Promise<unknown>, batch: ReviewBatch) => {
    setBusy(true);
    setFailure(null);
    try {
      await work(batch);
    } catch (e) {
      setFailure(errorMessage(e));
    }
    await load();
    setBusy(false);
  };

  return (
    <Container maxWidth="md" sx={{ py: { xs: 0, sm: 4 }, px: { xs: 0, sm: 2 } }}>
      <PageHeader title="To review" back="/inventory" />
      <Typography color="text.secondary" sx={{ mb: 2 }}>
        What Inventra found. Nothing is in your inventory until you add it.
      </Typography>
      {placeId && (
        <Alert
          severity="info"
          sx={{ mb: 2 }}
          action={
            <Button color="inherit" component={RouterLink} to="/review" sx={{ minHeight: 44 }}>
              Show all
            </Button>
          }
        >
          Only what goes in {data?.items[0]?.place?.path.at(-1) ?? 'this place'}.
        </Alert>
      )}
      {failure && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {failure}
        </Alert>
      )}
      {error && (
        <Alert
          severity="error"
          sx={{ mb: 2 }}
          action={
            <Button color="inherit" onClick={() => void load()} sx={{ minHeight: 44 }}>
              Retry
            </Button>
          }
        >
          The list did not load. {error}
        </Alert>
      )}
      {!data && !error && (
        <Box sx={{ display: 'grid', placeItems: 'center', py: 8 }}>
          <CircularProgress aria-label="Loading" />
        </Box>
      )}
      {data && data.total === 0 && (
        <Stack spacing={2} sx={{ alignItems: 'center', textAlign: 'center', py: 6 }}>
          <Typography>{placeId ? 'Nothing to review for this place.' : 'Nothing to review. Take photos, and what Inventra finds waits here.'}</Typography>
          <Button variant="contained" component={RouterLink} to="/capture" startIcon={<PhotoCameraOutlinedIcon />} sx={{ minHeight: 44 }}>
            Capture
          </Button>
        </Stack>
      )}
      {data &&
        SECTIONS.map(({ id, title }) => {
          const batches = data.items.filter((each) => each.section === id);
          if (batches.length === 0) return null;
          return (
            <Box component="section" key={id} aria-labelledby={`review-${id}`} sx={{ mb: 3 }}>
              <Typography id={`review-${id}`} component="h2" sx={{ fontWeight: 700, fontSize: '1.05rem', mb: 1.5 }}>
                {title}
              </Typography>
              <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
                {batches.map((batch) => (
                  <BatchRow
                    key={batch.id}
                    batch={batch}
                    busy={busy}
                    onRetry={(each) => void act((one) => retryCapture(api, one.id), each)}
                    onDismiss={(each) => void act((one) => dismissFailed(api, one.id), each)}
                  />
                ))}
              </Box>
            </Box>
          );
        })}
      {data && data.totalPages > 1 && (
        <Pagination
          page={page}
          count={data.totalPages}
          onChange={(_, next) => toPage(next)}
          sx={{ display: 'flex', justifyContent: 'center', '& .MuiPaginationItem-root': { minWidth: 44, height: 44 } }}
        />
      )}
    </Container>
  );
}
