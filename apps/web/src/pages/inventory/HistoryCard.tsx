import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, CircularProgress, Stack, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import RemoveIcon from '@mui/icons-material/Remove';
import { isPlatformApiError, usePlatformHost } from '@marinoscar/platform-web/core';

import { Card } from './Card';
import { describe, historyDate } from './history';
import { listMovements, type HistorySubject, type Movement, type MovementKind } from './movementApi';

const ICONS: Record<MovementKind, typeof AddIcon> = {
  receive: AddIcon,
  use: RemoveIcon,
  move: ArrowForwardIcon,
  adjust: EditOutlinedIcon,
  dispose: DeleteOutlineIcon,
};

export interface HistoryCardProps {
  subject: HistorySubject;
  unit: string;
  /** Read again when this changes: the record the screen has just reloaded. */
  refresh?: unknown;
}

/** What has happened to one product or one tracked thing, newest first. */
export function HistoryCard({ subject, unit, refresh }: HistoryCardProps) {
  const { api } = usePlatformHost();
  const [items, setItems] = useState<Movement[] | null>(null);
  const [pages, setPages] = useState({ page: 1, totalPages: 1 });
  const [failure, setFailure] = useState<{ message: string; page: number } | null>(null);
  const [busy, setBusy] = useState(false);
  /** Only the newest request may answer. */
  const request = useRef(0);
  const productId = 'productId' in subject ? subject.productId : undefined;
  const assetId = 'assetId' in subject ? subject.assetId : undefined;

  const load = useCallback(
    async (page: number) => {
      const mine = ++request.current;
      setBusy(true);
      setFailure(null);
      try {
        const result = await listMovements(api, productId ? { productId } : { assetId: assetId! }, page);
        if (mine !== request.current) return;
        setItems((current) => {
          if (page === 1 || !current) return result.items;
          const shown = new Set(current.map((item) => item.id));
          return [...current, ...result.items.filter((item) => !shown.has(item.id))];
        });
        setPages({ page, totalPages: result.totalPages });
      } catch (e) {
        if (mine !== request.current) return;
        setFailure({ message: isPlatformApiError(e) ? e.message : 'Could not reach the server. Try again.', page });
      }
      setBusy(false);
    },
    [api, productId, assetId],
  );

  useEffect(() => {
    void load(1);
  }, [load, refresh]);

  return (
    <Card title="History">
      {failure && (
        <Alert
          severity="error"
          sx={{ mt: 2 }}
          action={
            <Button color="inherit" onClick={() => void load(failure.page)} sx={{ minHeight: 44 }}>
              Retry
            </Button>
          }
        >
          {failure.message}
        </Alert>
      )}
      {!items && !failure && (
        <Box sx={{ display: 'grid', placeItems: 'center', py: 3 }}>
          <CircularProgress aria-label="Loading history" />
        </Box>
      )}
      {items?.length === 0 && (
        <Typography color="text.secondary" sx={{ pt: 2 }}>
          Nothing has happened yet. What you add, use or move shows here.
        </Typography>
      )}
      <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
        {items?.map((item) => {
          const entry = describe(item, subject, unit);
          const Icon = ICONS[item.kind];
          const added = item.kind === 'receive';
          return (
            <Stack
              component="li"
              key={item.id}
              id={`history-${item.id}`}
              tabIndex={-1}
              direction="row"
              spacing={2}
              sx={{ alignItems: 'center', py: 1.5, borderBottom: 1, borderColor: 'divider' }}
            >
              <Box
                sx={{ width: 44, height: 44, borderRadius: 2, bgcolor: added ? 'action.selected' : 'action.hover', display: 'grid', placeItems: 'center', flexShrink: 0 }}
              >
                <Icon color={added ? 'primary' : 'inherit'} aria-hidden />
              </Box>
              <Box sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
                <Typography sx={{ fontWeight: 600 }}>{entry.title}</Typography>
                <Typography variant="body2" color="text.secondary">
                  {entry.detail}
                </Typography>
              </Box>
              <Typography variant="body2" color="text.secondary" component="time" dateTime={item.occurredAt} sx={{ flexShrink: 0 }}>
                {historyDate(item.occurredAt)}
              </Typography>
            </Stack>
          );
        })}
      </Box>
      {items && pages.page < pages.totalPages && !failure && (
        <Button fullWidth disabled={busy} onClick={() => void load(pages.page + 1)} sx={{ minHeight: 44, mt: 1 }}>
          Show older
        </Button>
      )}
    </Card>
  );
}
