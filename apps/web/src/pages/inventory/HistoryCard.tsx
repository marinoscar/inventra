import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, CircularProgress, Link, Stack, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import DescriptionOutlinedIcon from '@mui/icons-material/DescriptionOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import RemoveIcon from '@mui/icons-material/Remove';
import UndoIcon from '@mui/icons-material/Undo';
import { isPlatformApiError, usePlatformHost } from '@marinoscar/platform-web/core';

import { Card } from './Card';
import { describe, historyDate } from './history';
import type { Purchase } from './purchaseApi';
import { listMovements, newKey, undoMovement, undoRefusal, type HistorySubject, type Movement, type MovementKind } from './movementApi';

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
  /** Each shows as "Purchase added", and names the order on what it added. */
  purchases?: Purchase[] | null;
  /** Read again when this changes: the record the screen has just reloaded. */
  refresh?: unknown;
  /** Called after an entry was undone, or turned out to be undone already: reload the record. */
  onChanged: () => void;
}

/** Brings the entry that reversed another into view. */
function show(id: string) {
  const entry = document.getElementById(`history-${id}`);
  entry?.scrollIntoView?.({ block: 'nearest' });
  entry?.focus();
}

/** What has happened to one product or one tracked thing, newest first. */
export function HistoryCard({ subject, unit, purchases, refresh, onChanged }: HistoryCardProps) {
  const { api, viewer } = usePlatformHost();
  const canWrite = viewer.hasPermission('inventory:write');
  const [items, setItems] = useState<Movement[] | null>(null);
  const [pages, setPages] = useState({ page: 1, totalPages: 1 });
  const [failure, setFailure] = useState<{ message: string; page: number } | null>(null);
  const [busy, setBusy] = useState(false);
  /** Only the newest request may answer. */
  const request = useRef(0);
  /** One key per entry, so pressing Undo again after a lost answer records nothing twice. */
  const keys = useRef(new Map<string, string>());
  const [undoing, setUndoing] = useState<string | null>(null);
  const [refused, setRefused] = useState<{ id: string; message: string } | null>(null);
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

  const undo = async (id: string) => {
    if (undoing) return;
    setUndoing(id);
    setRefused(null);
    const key = keys.current.get(id) ?? newKey();
    keys.current.set(id, key);
    try {
      await undoMovement(api, id, key);
      onChanged();
    } catch (e) {
      setRefused({ id, message: undoRefusal(e) });
      if (isPlatformApiError(e) && e.code === 'ALREADY_UNDONE') onChanged();
    }
    setUndoing(null);
  };

  // A purchase takes its place among the changes; older ones wait for "Show older".
  const oldest = items && pages.page < pages.totalPages ? items.at(-1)?.occurredAt : undefined;
  const entries = [
    ...(items ?? []).map((item) => ({ at: item.occurredAt, item, purchase: undefined })),
    ...(items ? (purchases ?? []) : [])
      .filter((purchase) => !oldest || purchase.createdAt >= oldest)
      .map((purchase) => ({ at: purchase.createdAt, item: undefined, purchase })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  const orderOf = (item: Movement) =>
    purchases?.find((purchase) => purchase.orderNumber && purchase.lines.some((line) => line.lotId && item.lines.some((each) => each.lotId === line.lotId)))?.orderNumber;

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
      {items && entries.length === 0 && (
        <Typography color="text.secondary" sx={{ pt: 2 }}>
          Nothing has happened yet. What you add, use or move shows here.
        </Typography>
      )}
      <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
        {entries.map(({ item, purchase }) => {
          if (purchase) {
            return (
              <Stack component="li" direction="row" spacing={2} key={`purchase-${purchase.id}`} sx={{ alignItems: 'center', py: 1.5, borderBottom: 1, borderColor: 'divider' }}>
                <Box sx={{ width: 44, height: 44, borderRadius: 2, bgcolor: 'action.hover', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
                  <DescriptionOutlinedIcon aria-hidden />
                </Box>
                <Box sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
                  <Typography sx={{ fontWeight: 600 }}>Purchase added</Typography>
                  <Typography variant="body2" color="text.secondary">
                    {purchase.orderNumber ? `From order ${purchase.orderNumber}` : purchase.seller ? `From ${purchase.seller}` : ''}
                  </Typography>
                </Box>
                <Typography variant="body2" color="text.secondary" component="time" dateTime={purchase.createdAt}>
                  {historyDate(purchase.createdAt)}
                </Typography>
              </Stack>
            );
          }
          const entry = describe(item!, subject, unit);
          const order = item!.kind === 'receive' ? orderOf(item!) : undefined;
          const Icon = ICONS[item!.kind];
          const added = item!.kind === 'receive';
          return (
            <Box component="li" key={item!.id} id={`history-${item!.id}`} tabIndex={-1} sx={{ py: 1.5, borderBottom: 1, borderColor: 'divider' }}>
              <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
                <Box
                  sx={{ width: 44, height: 44, borderRadius: 2, bgcolor: added ? 'action.selected' : 'action.hover', display: 'grid', placeItems: 'center', flexShrink: 0 }}
                >
                  <Icon color={added ? 'primary' : 'inherit'} aria-hidden />
                </Box>
                {/* On a phone the date and Undo go under the sentence. */}
                <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 2 }}>
                  <Box sx={{ flex: '1 1 180px', minWidth: 0, overflowWrap: 'anywhere' }}>
                    <Typography sx={{ fontWeight: 600 }}>{entry.title}</Typography>
                    <Typography variant="body2" color="text.secondary">
                      {order ? `${entry.detail.replace(/\.$/, '')}. From order ${order}` : entry.detail}
                    </Typography>
                  </Box>
                  <Typography variant="body2" color="text.secondary" component="time" dateTime={item!.occurredAt}>
                    {historyDate(item!.occurredAt)}
                  </Typography>
                  {item!.undoneById && (
                    <Link
                      href={`#history-${item!.undoneById}`}
                      variant="body2"
                      onClick={(event) => {
                        event.preventDefault();
                        show(item!.undoneById!);
                      }}
                      sx={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minHeight: 44, minWidth: 44 }}
                    >
                      Undone
                    </Link>
                  )}
                  {canWrite && item!.undoable && !item!.undoneById && (
                    <Button
                      variant="outlined"
                      color="inherit"
                      startIcon={<UndoIcon />}
                      aria-label={`Undo: ${entry.title}`}
                      disabled={undoing !== null}
                      onClick={() => void undo(item!.id)}
                      sx={{ minHeight: 44 }}
                    >
                      Undo
                    </Button>
                  )}
                </Box>
              </Stack>
              {refused?.id === item!.id && (
                <Alert severity="warning" sx={{ mt: 1 }} onClose={() => setRefused(null)}>
                  {refused.message}
                </Alert>
              )}
            </Box>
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
