// "Find out more" and what the web says about a saved item (item-story.png).
import { useCallback, useEffect, useState } from 'react';
import { Alert, Box, Button, Typography } from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import { usePlatformHost } from '@marinoscar/platform-web/core';

import { errorMessage } from '../properties/errors';
import { WebDetails, type WebFound } from '../capture/WebDetails';
import { Card } from './Card';

const action = { minHeight: 44 } as const;
const POLL_MS = 3000;

export function WebCard({ productId, onAdded }: { productId: string; onAdded: () => void }) {
  const { api, viewer } = usePlatformHost();
  const canFind = viewer.hasPermission('capture:use') && viewer.isFeatureEnabled('ai');
  const canAdd = viewer.hasPermission('inventory:write');
  const [lookup, setLookup] = useState<WebFound | null>(null);
  const [choice, setChoice] = useState<number | null>(null);
  const [unticked, setUnticked] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const path = `/products/${encodeURIComponent(productId)}/lookup`;

  const load = useCallback(
    () =>
      api
        .get<{ lookup: WebFound | null }>(choice === null ? path : `${path}?choice=${choice}`)
        .then((answer) => setLookup(answer?.lookup ?? null))
        // The rest of the item does not depend on it.
        .catch(() => undefined),
    [api, path, choice],
  );
  useEffect(() => {
    void load();
  }, [load]);
  const waiting = lookup?.status === 'waiting';
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(timer);
  }, [waiting, load]);

  const run = async (work: () => Promise<{ lookup: WebFound | null }>) => {
    setBusy(true);
    setFailure(null);
    try {
      setLookup((await work()).lookup);
    } catch (error) {
      setFailure(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const fields = (lookup?.values ?? []).filter((value) => value.change !== 'differs' && !unticked.has(value.field)).map((value) => value.field);
  if (!lookup && !canFind) return null;

  return (
    <Card title="Details from the web">
      <Box sx={{ pt: 2 }}>
        {failure && (
          <Alert severity="error" sx={{ mb: 2 }}>
            {failure}
          </Alert>
        )}
        {lookup && (
          <WebDetails
            keepDiffering
            web={{ ...lookup, values: lookup.values.map((value) => ({ ...value, ticked: !unticked.has(value.field) })) }}
            disabled={busy || !canAdd}
            onChoose={setChoice}
            onTick={(field, ticked) =>
              setUnticked((old) => {
                const next = new Set(old);
                if (ticked) next.delete(field);
                else next.add(field);
                return next;
              })
            }
          />
        )}
        {lookup?.status === 'done' && !lookup.reason && lookup.choices.length === 0 && lookup.values.length === 0 && (
          <Typography color="text.secondary">Everything found is already here.</Typography>
        )}
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5, mt: 2 }}>
          {canAdd && fields.length > 0 && (
            <Button
              variant="contained"
              disabled={busy}
              sx={action}
              onClick={() =>
                void run(async () => {
                  const answer = await api.put<{ lookup: WebFound | null }>(path, { fields, choice });
                  onAdded();
                  return answer;
                })
              }
            >
              Add {fields.length} {fields.length === 1 ? 'detail' : 'details'}
            </Button>
          )}
          {canFind && !waiting && (
            <Button variant="outlined" startIcon={<SearchIcon />} disabled={busy} sx={action} onClick={() => void run(() => api.post(path, {}))}>
              Find out more
            </Button>
          )}
        </Box>
      </Box>
    </Card>
  );
}
