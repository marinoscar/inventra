// Put away what has no place, several things at a time (phone-put-away.png).
import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, Checkbox, CircularProgress, Stack, TextField, Typography } from '@mui/material';
import CheckIcon from '@mui/icons-material/Check';
import PhotoCameraOutlinedIcon from '@mui/icons-material/PhotoCameraOutlined';
import { isPlatformApiError, usePlatformHost } from '@marinoscar/platform-web/core';
import { Link as RouterLink, useSearchParams } from 'react-router-dom';

import { Picture } from '../../pictures/Picture';
import { action, big, BottomBar, PageHeader, Shell } from '../capture/review/Shell';
import { UndoMessage } from '../inventory/actions/UndoMessage';
import { categoryOf } from '../inventory/itemApi';
import { newKey, undoRefusal } from '../inventory/movementApi';
import { PlacePicker, type PlaceSelection } from '../properties/PlacePicker';
import { idOf, listWaiting, PUT_AWAY_LIMIT, putAway, undoPutAway, type Waiting } from './api';
import { dropPutAway, heldPutAway, holdPutAway } from './scanned';

interface Group {
  key: string;
  title: string;
  detail: string;
  things: Waiting[];
}

const day = (date: string) => new Date(`${date}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

/** By purchase, as the server orders them, then the rest. */
function groupsOf(things: Waiting[]): Group[] {
  const groups = new Map<string, Group>();
  for (const thing of things) {
    const { purchase } = thing;
    const key = purchase?.id ?? 'other';
    const group = groups.get(key) ?? {
      key,
      title: purchase ? (purchase.seller ?? 'A purchase') : 'Other',
      detail: purchase ? (purchase.purchasedOn ? `Bought ${day(purchase.purchasedOn)}` : 'Bought') : 'Added by hand',
      things: [],
    };
    group.things.push(thing);
    groups.set(key, group);
  }
  return [...groups.values()];
}

const lineOf = (thing: Waiting) =>
  [categoryOf(thing.categoryId)?.label, thing.usualPlace ? `You keep others in ${thing.usualPlace.path.join(', ')}` : null]
    .filter(Boolean)
    .join('. ');

export function PutAwayPage() {
  const { api, viewer } = usePlatformHost();
  const [params] = useSearchParams();
  const asked = params.get('place');
  const [things, setThings] = useState<Waiting[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set(asked ? (heldPutAway()?.chosen ?? []) : []));
  /** What is typed under "How many"; left out: all of it. */
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [place, setPlace] = useState<PlaceSelection | null>(null);
  const [placeName, setPlaceName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ title: string; movementIds: string[]; key: string } | null>(null);
  /** The same press again, after no answer, records nothing new. */
  const sent = useRef<{ of: string; key: string } | null>(null);

  const load = useCallback(async () => {
    setLoadFailed(false);
    try {
      setThings(await listWaiting(api));
    } catch {
      setLoadFailed(true);
    }
  }, [api]);
  useEffect(() => {
    void load();
  }, [load]);

  // A place from a label, or from "Put away here".
  useEffect(() => {
    if (!asked) return;
    void api
      .get<{ id: string; propertyId: string }>(`/places/${encodeURIComponent(asked)}`)
      .then((found) => setPlace({ propertyId: found.propertyId, placeId: found.id }))
      .catch(() => {});
  }, [api, asked]);

  useEffect(() => holdPutAway({ chosen: [...chosen] }), [chosen]);
  // Leaving the screen for another one of the app gives labels back to Properties.
  useEffect(() => dropPutAway, []);

  const placeId = place?.placeId ?? null;
  useEffect(() => {
    setPlaceName(null);
    if (!placeId) return;
    let current = true;
    void api
      .get<{ name: string }>(`/places/${encodeURIComponent(placeId)}`)
      .then((found) => current && setPlaceName(found.name))
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [api, placeId]);

  const canWrite = viewer.hasPermission('inventory:write');
  const picked = (things ?? []).filter((thing) => chosen.has(idOf(thing)));
  const amountOf = (thing: Waiting) => {
    const typed = amounts[idOf(thing)];
    return typed === undefined || typed === '' ? thing.quantity : Number(typed);
  };
  const wrong = (thing: Waiting) => !(amountOf(thing) > 0 && amountOf(thing) <= thing.quantity);
  const ready = canWrite && placeId !== null && picked.length > 0 && picked.length <= PUT_AWAY_LIMIT && !picked.some(wrong);

  const choose = (ids: string[], on: boolean) =>
    setChosen((old) => {
      const next = new Set(old);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });

  const put = async () => {
    const items = picked.map((thing) => ({
      ...(thing.lotId ? { lotId: thing.lotId } : { assetId: thing.assetId! }),
      ...(amountOf(thing) < thing.quantity ? { quantity: amountOf(thing) } : {}),
    }));
    const of = JSON.stringify([placeId, items]);
    if (sent.current?.of !== of) sent.current = { of, key: newKey() };
    setBusy(true);
    setFailure(null);
    try {
      const { movementIds } = await putAway(api, placeId!, items, sent.current.key);
      sent.current = null;
      setDone({ title: `${items.length} ${items.length === 1 ? 'thing' : 'things'} put in ${placeName ?? 'the place'}`, movementIds, key: newKey() });
      setChosen(new Set());
      setAmounts({});
      await load();
    } catch (e) {
      if (isPlatformApiError(e) && e.status < 500) {
        sent.current = null;
        setFailure(e.message);
        await load();
      } else setFailure('Could not reach the server. Try again.');
    }
    setBusy(false);
  };

  return (
    <Shell>
      <Box sx={{ px: { xs: 2, sm: 0 }, maxWidth: 720, mx: 'auto' }}>
        <PageHeader title="Put away" back="/inventory" />
        <Typography color="text.secondary" sx={{ mb: 2 }}>
          Things you have with no place yet. Choose some, then say where they go.
        </Typography>
        {failure && (
          <Alert severity="error" sx={{ mb: 2 }}>
            {failure}
          </Alert>
        )}
        {loadFailed && (
          <Alert
            severity="error"
            action={
              <Button color="inherit" onClick={() => void load()}>
                Retry
              </Button>
            }
          >
            Could not read what is waiting.
          </Alert>
        )}
        {!things && !loadFailed && (
          <Box sx={{ display: 'grid', placeItems: 'center', py: 6 }}>
            <CircularProgress aria-label="Loading" />
          </Box>
        )}
        {things?.length === 0 && (
          <Stack spacing={2} sx={{ alignItems: 'flex-start' }}>
            <Typography>Nothing to put away. Everything has a place.</Typography>
            <Button variant="outlined" color="inherit" component={RouterLink} to="/inventory" sx={action}>
              Go to Inventory
            </Button>
          </Stack>
        )}
        {groupsOf(things ?? []).map((group) => (
          <Box key={group.key} component="section" aria-label={group.title} sx={{ mb: 3 }}>
            <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', gap: 2, mb: 1 }}>
              <Box sx={{ minWidth: 0 }}>
                <Typography component="h2" sx={{ fontWeight: 700, overflowWrap: 'anywhere' }}>
                  {group.title}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  {group.detail}
                </Typography>
              </Box>
              {group.things.length > 1 && canWrite && (
                <Button variant="outlined" color="inherit" onClick={() => choose(group.things.map(idOf), true)} sx={{ ...action, borderColor: 'divider', flexShrink: 0 }}>
                  Choose all {group.things.length}
                </Button>
              )}
            </Stack>
            <Box component="ul" sx={{ m: 0, p: 0, listStyle: 'none' }}>
              {group.things.map((thing) => {
                const id = idOf(thing);
                const on = chosen.has(id);
                return (
                  <Fragment key={id}>
                    <Box component="li" sx={{ borderTop: 1, borderColor: 'divider', py: 1.5 }}>
                      <Box component="label" sx={{ display: 'flex', alignItems: 'center', gap: 1.5, minHeight: 44, cursor: 'pointer' }}>
                        <Checkbox checked={on} disabled={!canWrite} onChange={(event) => choose([id], event.target.checked)} sx={{ width: 44, height: 44, ml: -1 }} />
                        <Box component="span" aria-hidden sx={{ flexShrink: 0 }}>
                          <Picture picture={null} alt="" use="list" categoryId={thing.categoryId} sx={{ width: 56 }} />
                        </Box>
                        <Box component="span" sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
                          <Typography component="span" sx={{ display: 'block', fontWeight: 700 }}>
                            {thing.name}
                          </Typography>
                          <Typography component="span" variant="body2" color="text.secondary" sx={{ display: 'block' }}>
                            {lineOf(thing)}
                          </Typography>
                        </Box>
                        <Typography component="span" sx={{ fontWeight: 800 }}>
                          {thing.quantity}
                        </Typography>
                      </Box>
                      {on && thing.lotId && thing.quantity > 1 && (
                        <TextField
                          label={`How many of ${thing.name}`}
                          type="number"
                          size="small"
                          value={amounts[id] ?? String(thing.quantity)}
                          onChange={(event) => setAmounts((old) => ({ ...old, [id]: event.target.value }))}
                          error={wrong(thing)}
                          helperText={wrong(thing) ? `Up to ${thing.quantity}` : undefined}
                          slotProps={{ htmlInput: { min: 0, max: thing.quantity, step: 'any', inputMode: 'decimal' } }}
                          sx={{ ml: 6, mt: 1, '& .MuiInputBase-root': { minHeight: 44 } }}
                        />
                      )}
                    </Box>
                  </Fragment>
                );
              })}
            </Box>
          </Box>
        ))}
        {Boolean(things?.length) && canWrite && (
          <>
            <Stack spacing={1.5} sx={{ alignItems: 'flex-start' }}>
              <Box sx={{ alignSelf: 'stretch' }}>
                <PlacePicker label="Where do they go?" value={place} onChange={setPlace} />
              </Box>
              {placeId && viewer.isFeatureEnabled('ai') && viewer.hasPermission('capture:use') && (
                <Button variant="outlined" color="inherit" startIcon={<PhotoCameraOutlinedIcon />} component={RouterLink} to={`/capture?place=${placeId}`} sx={{ ...action, borderColor: 'divider' }}>
                  Photograph the shelf
                </Button>
              )}
              {picked.length > PUT_AWAY_LIMIT && <Alert severity="warning">Choose {PUT_AWAY_LIMIT} at most.</Alert>}
            </Stack>
            <BottomBar>
              <Button variant="contained" startIcon={<CheckIcon />} disabled={!ready || busy} onClick={() => void put()} sx={{ ...big, flex: 1 }}>
                {`Put ${picked.length}${placeName ? ` in ${placeName}` : ' away'}`}
              </Button>
            </BottomBar>
          </>
        )}
      </Box>
      {done && (
        <UndoMessage
          key={done.key}
          title={done.title}
          undoable
          onUndo={async () => {
            await undoPutAway(api, done.movementIds, done.key);
            await load();
            return { title: 'Undone.', detail: 'They have no place again.' };
          }}
          refusal={undoRefusal}
          onClose={() => setDone(null)}
        />
      )}
    </Shell>
  );
}
