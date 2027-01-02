import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Alert, Box, Button, ButtonBase, CircularProgress, Container, IconButton, Link, Paper, Stack, TextField, Typography, useMediaQuery, useTheme } from '@mui/material';
import ArrowBackIosNewIcon from '@mui/icons-material/ArrowBackIosNew';
import CheckIcon from '@mui/icons-material/Check';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import PhotoCameraOutlinedIcon from '@mui/icons-material/PhotoCameraOutlined';
import PlaceOutlinedIcon from '@mui/icons-material/PlaceOutlined';
import { isPlatformApiError, usePlatformHost } from '@marinoscar/platform-web/core';
import { Link as RouterLink, useNavigate, useParams } from 'react-router-dom';

import { Picture } from '../../pictures/Picture';
import { attributeRows, saveErrors, type FieldErrors } from '../inventory/itemApi';
import { newKey } from '../inventory/movementApi';
import { errorMessage } from '../properties/errors';
import { propertyUrl } from '../properties/tree';
import {
  acceptProposals,
  getCapture,
  rejectProposal,
  retryCapture,
  setCapturePlace,
  setCapturePurpose,
  undoAccept,
  updateProposal,
  type Capture,
  type Proposal,
  type ProposalPatch,
} from './api';
import { Tag } from './Chip';
import { count, failureText, isOpen, needsYou, placeOf } from './display';
import { draftOf, hasChanges, patchOf, type Draft } from './draft';
import { PhotoWithBoxes } from './PhotoWithBoxes';
import { PlaceReview } from './PlaceReview';
import { CategorySelect, PlaceOverride, ProposalEditor, QuantityInput } from './ProposalEditor';
import { ProposalRow } from './ProposalRow';
import { QuestionCard } from './QuestionCard';
import { rememberPlace, usePlaces } from './usePlaces';
import { WhereField, type WhereValue } from './WhereField';

const action = { minHeight: 44 } as const;
const card = { p: { xs: 2, sm: 3 }, borderRadius: 3 } as const;
/** How long a typed place rests before it is saved. */
const PLACE_SAVE_MS = 500;
const POLL_MS = [1500, 2000, 3000, 5000];

interface Editing {
  id: string;
  draft: Draft;
  /** All the fields are shown. The one-thing form also keeps a draft while they are not. */
  open: boolean;
  /** The person chose "Something else": saving is the answer. */
  other: boolean;
}

/** `/capture/:id`: what was found in the photos, to check and add. The server holds the state. */
export function ReviewPage() {
  const { id = '' } = useParams();
  return <Review key={id} id={id} />;
}

function Review({ id }: { id: string }) {
  const { api, viewer } = usePlatformHost();
  const navigate = useNavigate();
  const theme = useTheme();
  const phone = useMediaQuery(theme.breakpoints.down('sm'));
  const places = usePlaces();
  const canAdd = viewer.hasPermission('inventory:write');

  const [capture, setCapture] = useState<Capture | null>(null);
  const [loadError, setLoadError] = useState<{ message: string; gone: boolean } | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [photoId, setPhotoId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [where, setWhere] = useState<WhereValue | null>(null);
  const [placeOpen, setPlaceOpen] = useState(false);
  const keys = useRef<{ of: string; key: string } | null>(null);

  const show = useCallback((next: Capture) => {
    setCapture(next);
    setLoadError(null);
  }, []);

  const load = useCallback(async () => {
    try {
      show(await getCapture(api, id));
    } catch (e) {
      const gone = isPlatformApiError(e) && e.status === 404;
      setLoadError({ message: gone ? 'This capture is not here.' : errorMessage(e), gone });
    }
  }, [api, id, show]);

  useEffect(() => {
    void load();
  }, [load]);

  // Looked at on the server; this screen only asks again.
  const processing = capture?.status === 'processing';
  useEffect(() => {
    if (!processing) return;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    const ask = async () => {
      // A missed poll is not a failure: the next one says.
      const next = await getCapture(api, id).catch(() => null);
      if (stopped) return;
      if (next) show(next);
      tries += 1;
      timer = setTimeout(() => void ask(), POLL_MS[Math.min(tries, POLL_MS.length - 1)]);
    };
    timer = setTimeout(() => void ask(), POLL_MS[0]);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [api, id, processing, show]);

  const place: WhereValue = where ?? { placeId: capture?.placeId ?? null, unresolved: false };

  // "Put them in" is kept by the server, so leaving and coming back keeps it.
  useEffect(() => {
    if (!where || where.unresolved || !capture || where.placeId === capture.placeId) return;
    const timer = setTimeout(() => {
      rememberPlace(where.placeId);
      setCapturePlace(api, id, where.placeId).then(show, (e: unknown) => setFailure(errorMessage(e)));
    }, PLACE_SAVE_MS);
    return () => clearTimeout(timer);
  }, [api, id, where, capture, show]);

  /** A refused change: what is wrong, and the capture as it is now. */
  const refused = async (e: unknown, proposalIds: string[] = []) => {
    if (isPlatformApiError(e) && (e.code === 'PROPOSAL_STATE' || e.code === 'CAPTURE_STATE')) {
      const now = await getCapture(api, id).catch(() => null);
      if (now) show(now);
      const decided = now?.proposals.some((each) => proposalIds.includes(each.id) && !isOpen(each));
      setEditing(null);
      setFailure(decided ? 'Someone else already decided this one. This is how it is now.' : errorMessage(e));
      return;
    }
    const { fields, message } = saveErrors(e);
    setFieldErrors(fields);
    const listed = Object.entries(fields)
      .map(([path, text]) => `${path}: ${text}`)
      .join('. ');
    setFailure(message ?? (listed || errorMessage(e)));
  };

  const clear = () => {
    setFailure(null);
    setNotice(null);
    setFieldErrors({});
  };

  /** Runs one change; true when the server took it. */
  const run = async (work: () => Promise<Capture>, proposalIds: string[] = []) => {
    setBusy(true);
    clear();
    let done = false;
    try {
      show(await work());
      done = true;
    } catch (e) {
      await refused(e, proposalIds);
    }
    setBusy(false);
    return done;
  };

  const proposals = capture?.proposals.filter((each) => each.status !== 'rejected') ?? [];
  const open = proposals.filter(isOpen);
  const ready = open.filter((each) => each.status === 'ready');
  /** One thing found: a filled-in form instead of a list. */
  const single = proposals.length === 1 && open.length === 1;
  const one = single ? open[0]! : null;

  const editingProposal = editing ? open.find((each) => each.id === editing.id) : undefined;
  const draftFor = (proposal: Proposal) => (editing?.id === proposal.id ? editing.draft : draftOf(proposal));
  const edit = (proposal: Proposal, other = false) => {
    setFieldErrors({});
    setSelected(proposal.id);
    setEditing({ id: proposal.id, draft: draftFor(proposal), open: true, other });
  };
  const change = (proposal: Proposal, draft: Draft) => {
    const same = editing?.id === proposal.id ? editing : null;
    setEditing({ id: proposal.id, draft, open: same?.open ?? false, other: same?.other ?? false });
  };

  const save = async () => {
    if (!editing || !editingProposal) return;
    const patch: ProposalPatch = { ...patchOf(editingProposal, editing.draft), ...(editing.other ? { answer: { other: true } as const } : {}) };
    if (Object.keys(patch).length === 0) return setEditing(null);
    if (await run(() => updateProposal(api, editing.id, patch), [editing.id])) {
      setEditing(null);
      setNotice('Saved.');
    }
  };

  const answer = async (proposal: Proposal, optionId: string) => {
    if (await run(() => updateProposal(api, proposal.id, { answer: { optionId } }), [proposal.id])) setNotice(`${proposal.name} is ready to add.`);
  };

  const reject = async (proposal: Proposal) => {
    if (await run(() => rejectProposal(api, proposal.id), [proposal.id])) {
      setEditing(null);
      setNotice(`${proposal.name} will not be added.`);
    }
  };

  const add = async () => {
    const ids = ready.map((each) => each.id);
    setBusy(true);
    clear();
    try {
      // What is still being typed is saved first, so nothing is added that was not seen.
      if (editing && editingProposal && !editing.other && hasChanges(editingProposal, editing.draft)) {
        show(await updateProposal(api, editing.id, patchOf(editingProposal, editing.draft)));
      }
      setEditing(null);
      const input = { proposalIds: ids, placeId: place.placeId };
      // The same change sent again keeps its key, so a lost answer adds nothing twice.
      const of = JSON.stringify(input);
      if (keys.current?.of !== of) keys.current = { of, key: newKey() };
      const done = await acceptProposals(api, id, input, keys.current.key);
      keys.current = null;
      rememberPlace(place.placeId);
      setWhere(null);
      setSelected(null);
      show(done.capture);
    } catch (e) {
      // An answer was received, so a changed retry is a new change.
      if (isPlatformApiError(e) && e.status < 500) keys.current = null;
      await refused(e, ids);
    }
    setBusy(false);
  };

  const undo = async (acceptId: string) => {
    if (await run(() => undoAccept(api, id, acceptId))) setNotice('Undone. Nothing of that was kept.');
  };

  if (!capture) {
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

  const photo = capture.photos.find((each) => each.id === photoId) ?? capture.photos[0];
  const retake = (
    <Button variant="outlined" color="inherit" component={RouterLink} to="/capture" startIcon={<PhotoCameraOutlinedIcon />} sx={action}>
      Retake
    </Button>
  );
  const byHand = canAdd && (
    <Button variant="outlined" color="inherit" component={RouterLink} to="/inventory/new" sx={action}>
      Add by hand
    </Button>
  );

  const header = (title: string, subtitle?: string, actions?: ReactNode) => (
    <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', gap: 2, flexWrap: 'wrap', mb: { xs: 2, sm: 3 } }}>
      <Stack direction="row" sx={{ alignItems: 'center', gap: 0.5, minWidth: 0 }}>
        {phone && (
          <IconButton aria-label="Back" onClick={() => navigate('/inventory')} sx={{ width: 44, height: 44, ml: -1 }}>
            <ArrowBackIosNewIcon fontSize="small" />
          </IconButton>
        )}
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="h4" component="h1" sx={{ overflowWrap: 'anywhere', fontSize: { xs: '1.35rem', sm: '2.125rem' } }}>
            {title}
          </Typography>
          {subtitle && <Typography color="text.secondary">{subtitle}</Typography>}
        </Box>
      </Stack>
      {actions && (
        <Stack direction="row" useFlexGap sx={{ gap: 1.5, flexWrap: 'wrap' }}>
          {actions}
        </Stack>
      )}
    </Stack>
  );

  // The photos look like a place: the person may record them as one instead.
  const offerPlace =
    capture.purpose === 'items' &&
    capture.suggestedPurpose === 'place' &&
    viewer.hasPermission('places:write') &&
    !capture.accepts.some((accept) => !accept.undoneAt);

  const alerts = (
    <Box sx={{ mb: failure || notice || offerPlace ? 2 : 0 }}>
      {offerPlace && (
        <Alert
          severity="info"
          sx={{ mb: failure || notice ? 2 : 0, flexWrap: 'wrap' }}
          action={
            <Button color="inherit" variant="outlined" disabled={busy} onClick={() => void run(() => setCapturePurpose(api, id, 'place'))} sx={action}>
              Record this as a place
            </Button>
          }
        >
          This looks like a room or a piece of storage.
        </Alert>
      )}
      {failure && <Alert severity="error">{failure}</Alert>}
      <Box role="status">{notice && <Alert severity="success" icon={false} role="presentation">{notice}</Alert>}</Box>
    </Box>
  );

  const photoAlt = (index: number) => (capture.photos.length > 1 ? `Photo ${index} of ${capture.photos.length}` : 'Your photo');
  const strip = capture.photos.length > 1 && (
    <Box role="group" aria-label="Photos" sx={{ display: 'flex', gap: 1, overflowX: 'auto', py: 1.5, px: 0.5 }}>
      {capture.photos.map((each, index) => (
        <ButtonBase
          key={each.id}
          focusRipple
          aria-label={photoAlt(index + 1)}
          aria-pressed={each.id === photo?.id}
          onClick={() => setPhotoId(each.id)}
          sx={{ borderRadius: '14px', p: '2px', border: 2, borderColor: each.id === photo?.id ? 'primary.main' : 'transparent', '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main' } }}
        >
          <Box component="span" aria-hidden sx={{ display: 'block' }}>
            <Picture picture={each.picture} alt="" use="list" retry={false} sx={{ width: 56 }} />
          </Box>
        </ButtonBase>
      ))}
    </Box>
  );

  const choose = (proposalId: string) => {
    const next = selected === proposalId ? null : proposalId;
    setSelected(next);
    const on = proposals.find((each) => each.id === next)?.photoId;
    if (on) setPhotoId(on);
  };

  const picture = photo && (
    <Box>
      <PhotoWithBoxes
        photo={photo}
        proposals={capture.purpose === 'place' ? [] : open.filter((each) => each.photoId === photo.id)}
        selectedId={selected}
        onSelect={choose}
        alt={photoAlt(capture.photos.indexOf(photo) + 1)}
      />
      {strip}
    </Box>
  );

  // -------------------------------------------------------------- Working, failed, nothing

  if (capture.status === 'processing') {
    return (
      <Shell>
        {header(capture.purpose === 'place' ? 'New place' : 'Capture')}
        <Paper variant="outlined" sx={{ ...card, textAlign: 'center', mb: 2 }}>
          <Stack spacing={2} sx={{ alignItems: 'center' }} role="status">
            <CircularProgress aria-label="Working" />
            <Typography variant="h6" component="p">
              Looking at {count(capture.photos.length, 'photo', 'photos')}
            </Typography>
            <Typography color="text.secondary">You can leave this screen. It keeps going, and you find it again under Capture.</Typography>
          </Stack>
        </Paper>
        {picture}
      </Shell>
    );
  }

  if (capture.purpose === 'place') {
    return (
      <Shell>
        <PlaceReview capture={capture} places={places} phone={phone} onChange={show} />
      </Shell>
    );
  }

  if (capture.status === 'failed') {
    return (
      <Shell>
        {header('Capture')}
        {alerts}
        <Alert severity="error" sx={{ mb: 2 }}>
          {failureText(capture.failureCode)} Your photos are kept.
        </Alert>
        <Stack direction="row" useFlexGap sx={{ gap: 1.5, flexWrap: 'wrap', mb: 2 }}>
          <Button variant="contained" disabled={busy} onClick={() => void run(() => retryCapture(api, id))} sx={action}>
            Retry
          </Button>
          {byHand}
          {retake}
        </Stack>
        {picture}
      </Shell>
    );
  }

  if (capture.proposals.length === 0) {
    return (
      <Shell>
        {header(`Nothing found in ${capture.photos.length > 1 ? 'these photos' : 'this photo'}`)}
        <Typography color="text.secondary" sx={{ mb: 2 }}>
          Try again with more light or a closer view, or add it by hand.
        </Typography>
        {alerts}
        <Stack direction="row" useFlexGap sx={{ gap: 1.5, flexWrap: 'wrap', mb: 2 }}>
          {retake}
          {byHand}
        </Stack>
        {picture}
      </Shell>
    );
  }

  // -------------------------------------------------------------- What was added

  const added = capture.accepts
    .filter((accept) => !accept.undoneAt)
    .map((accept) => {
      const items = capture.proposals.filter((each) => accept.proposalIds.includes(each.id) && each.accepted?.acceptId === accept.id);
      const where = items.map((each) => placeOf(each, capture)).find(Boolean);
      const by = items[0]?.decidedBy;
      return { accept, items, where, by: by && by.id !== viewer.userId ? (by.name ?? 'someone else') : null };
    })
    .filter((each) => each.items.length > 0);

  const addedList = added.map(({ accept, items, where, by }) => (
    <Alert key={accept.id} severity="success" sx={{ mb: 2, '& .MuiAlert-message': { minWidth: 0, flex: 1 } }}>
      <Typography sx={{ fontWeight: 700 }}>
        {by ? `${by} added ` : 'Added '}
        {items.length === 1 ? items[0]!.name : count(items.length, 'item', 'items')}
      </Typography>
      <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
        {items.map((item) => (
          <li key={item.id}>
            <Link
              component={RouterLink}
              to={item.accepted!.assetIds[0] ? `/inventory/assets/${item.accepted!.assetIds[0]}` : `/inventory/products/${item.accepted!.productId}`}
              color="inherit"
              sx={{ display: 'inline-flex', alignItems: 'center', minHeight: 44 }}
            >
              {item.name}
            </Link>
          </li>
        ))}
      </Box>
      <Stack direction="row" useFlexGap sx={{ gap: 1.5, flexWrap: 'wrap', mt: 1 }}>
        {where && (
          <Button color="inherit" variant="outlined" component={RouterLink} to={propertyUrl(where.propertyId, where.id)} sx={action}>
            Open {where.path.at(-1)}
          </Button>
        )}
        {canAdd && (
          <Button color="inherit" variant="outlined" disabled={busy} onClick={() => void undo(accept.id)} sx={action}>
            Undo
          </Button>
        )}
      </Stack>
    </Alert>
  ));

  if (open.length === 0) {
    return (
      <Shell>
        {header(added.length ? 'All done' : 'Nothing was added', added.length ? undefined : 'Everything was set aside.')}
        {alerts}
        {addedList}
        <Stack direction="row" useFlexGap sx={{ gap: 1.5, flexWrap: 'wrap', mb: 2 }}>
          <Button variant="contained" component={RouterLink} to="/capture" startIcon={<PhotoCameraOutlinedIcon />} sx={action}>
            Capture more
          </Button>
          <Button variant="outlined" color="inherit" component={RouterLink} to="/inventory" sx={action}>
            Inventory
          </Button>
        </Stack>
        {picture}
      </Shell>
    );
  }

  // -------------------------------------------------------------- Review

  const common = { places, errors: fieldErrors };
  const here = places.options.find((option) => option.placeId === place.placeId);
  const path = here?.path ?? (place.placeId === capture.placeId ? capture.place?.path : undefined);
  const property = here?.propertyName ?? capture.place?.propertyName;
  const nothing = 'Nothing is saved until you add it.';
  const subtitle = path ? `${path.join(', ')}, ${property}. ${nothing}` : nothing;

  const saveLabel = one
    ? path
      ? `Save in ${path.at(-1)}`
      : 'Save'
    : `Add ${ready.length} ready ${ready.length === 1 ? 'item' : 'items'}`;
  const addButton = canAdd && (
    <Button
      variant="contained"
      startIcon={phone ? undefined : <CheckIcon />}
      disabled={busy || ready.length === 0 || place.unresolved}
      onClick={() => void add()}
      sx={{ ...action, ...(phone && { flex: 1, minHeight: 52, borderRadius: 3 }) }}
    >
      {saveLabel}
    </Button>
  );

  const editor = (proposal: Proposal, without?: 'basics') => (
    <ProposalEditor proposal={proposal} draft={draftFor(proposal)} onChange={(draft) => change(proposal, draft)} without={without} {...common} />
  );

  const savers = (proposal: Proposal) => (
    <Stack direction="row" useFlexGap sx={{ gap: 1.5, flexWrap: 'wrap', mt: 2 }}>
      <Button variant="outlined" disabled={busy} onClick={() => void save()} sx={action}>
        {editing?.other ? 'Save answer' : 'Save changes'}
      </Button>
      <Button color="inherit" onClick={() => setEditing(null)} sx={action}>
        Cancel
      </Button>
      <Button color="inherit" disabled={busy} onClick={() => void reject(proposal)} sx={action}>
        Do not add this
      </Button>
    </Stack>
  );

  const question = (proposal: Proposal) =>
    proposal.question && (
      <QuestionCard proposal={proposal} busy={busy} onAnswer={(optionId) => void answer(proposal, optionId)} onOther={() => edit(proposal, true)} />
    );

  const bottomBar = phone && (
    <Box
      sx={{
        position: 'sticky',
        bottom: 'calc(56px + env(safe-area-inset-bottom, 0px))',
        zIndex: 3,
        bgcolor: 'background.default',
        display: 'flex',
        gap: 1.5,
        py: 1.5,
        mt: 2,
      }}
    >
      <Button
        variant="outlined"
        color="inherit"
        startIcon={<EditOutlinedIcon />}
        aria-expanded={Boolean(editing?.open)}
        onClick={() => {
          if (editing?.open) return setEditing(null);
          const target = open.find((each) => each.id === selected) ?? open[0]!;
          edit(target);
        }}
        sx={{ minHeight: 52, borderRadius: 3, px: 3 }}
      >
        Edit
      </Button>
      {addButton}
    </Box>
  );

  // ---------------------------------------------------------- One thing

  if (one) {
    const draft = draftFor(one);
    const expanded = editing?.id === one.id && editing.open;
    const madeBy = [one.brand, one.model].filter(Boolean).join(' ');
    const rows = [
      { label: 'Brand and model', value: madeBy, edited: one.editedFields.some((field) => field === 'brand' || field === 'model') },
      ...attributeRows(one).map((row) => ({ label: row.label, value: row.value, edited: one.editedFields.includes(row.field) })),
      { label: 'Good for', value: one.usedFor ?? '', edited: one.editedFields.includes('usedFor') },
      ...one.extraDetails.map((row) => ({ label: row.label, value: row.value, edited: one.editedFields.includes('extraDetails') })),
    ].filter((row) => row.value);
    // Shown as read only where the text on the label says the same.
    const read = (value: string) => Boolean(one.labelText) && value.split(' ').some((word) => word.length > 1 && one.labelText!.toLowerCase().includes(word.toLowerCase()));

    return (
      <Shell>
        {header(
          one.name,
          phone ? undefined : subtitle,
          !phone && (
            <>
              {retake}
              <Button
                variant="outlined"
                color="inherit"
                startIcon={<EditOutlinedIcon />}
                aria-expanded={expanded}
                onClick={() => (expanded ? setEditing(null) : edit(one))}
                sx={action}
              >
                Edit
              </Button>
              {addButton}
            </>
          ),
        )}
        {alerts}
        {addedList}
        <Box sx={{ display: 'grid', gap: 3, alignItems: 'start', gridTemplateColumns: { xs: '1fr', md: 'minmax(0, 1fr) minmax(0, 1fr)' } }}>
          <Stack spacing={2} sx={{ minWidth: 0 }}>
            {picture}
            {question(one)}
          </Stack>
          <Stack spacing={2} sx={{ minWidth: 0 }}>
            {one.productId === null && (
              <TextField
                label="Name"
                value={draft.name}
                onChange={(event) => change(one, { ...draft, name: event.target.value })}
                error={Boolean(fieldErrors.name)}
                helperText={fieldErrors.name}
                fullWidth
                slotProps={{ htmlInput: { maxLength: 200 } }}
              />
            )}
            <WhereField label="Where does it go?" places={places} value={place} onChange={setWhere} known={capture.place} />
            {one.placeId && <Typography color="text.secondary">Goes in {one.place?.path.join(', ')} instead. Change it under Edit.</Typography>}
            <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: one.productId ? '1fr' : '1fr 1fr' }}>
              {one.productId === null && <CategorySelect draft={draft} onChange={(next) => change(one, next)} errors={fieldErrors} />}
              <QuantityInput draft={draft} onChange={(next) => change(one, next)} errors={fieldErrors} />
            </Box>
            {one.product && (
              <Box>
                <Tag tone="primary">Known item</Tag>
                <Typography color="text.secondary" sx={{ mt: 1 }}>
                  Adds to {one.product.name}. You have {one.product.held}.{one.match?.reason ? ` ${one.match.reason}.` : ''}
                </Typography>
              </Box>
            )}
            {expanded ? (
              <Box>
                {editor(one, 'basics')}
                <Box sx={{ mt: 2 }}>
                  <PlaceOverride one={one} draft={draft} places={places} onChange={(next) => change(one, next)} />
                </Box>
                {savers(one)}
              </Box>
            ) : (
              <Box component="dl" sx={{ m: 0 }}>
                {rows.map((row) => (
                  <Box key={row.label} sx={{ display: 'flex', justifyContent: 'space-between', gap: 2, py: 1.5, borderTop: 1, borderColor: 'divider' }}>
                    <Typography component="dt" color="text.secondary">
                      {row.label}
                    </Typography>
                    <Box component="dd" sx={{ m: 0, display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', alignItems: 'center', gap: 1, textAlign: 'right' }}>
                      <Typography sx={{ fontWeight: 700, overflowWrap: 'anywhere' }}>{row.value}</Typography>
                      {!row.edited && (read(row.value) ? <Tag tone="primary">Label read</Tag> : <Tag tone="neutral">Suggested</Tag>)}
                    </Box>
                  </Box>
                ))}
              </Box>
            )}
          </Stack>
        </Box>
        {bottomBar}
      </Shell>
    );
  }

  // ---------------------------------------------------------- Several things

  /** One question at a time: the chosen one's, else the first that waits. */
  const asking = open.find((each) => each.id === selected && needsYou(each)) ?? open.find(needsYou);
  // On a phone what needs the person comes first; on a desktop the numbers run in order.
  const listed = phone ? [...open].sort((a, b) => Number(needsYou(b)) - Number(needsYou(a)) || a.position - b.position) : open;
  const things = count(proposals.length, 'thing', 'things');
  const title = phone ? `${things} found` : `${things} found in ${capture.photos.length > 1 ? 'these photos' : 'this photo'}`;

  const under = (proposal: Proposal) => {
    if (editing?.id === proposal.id) {
      return (
        <Box sx={{ pt: 2 }}>
          {editor(proposal)}
          {savers(proposal)}
        </Box>
      );
    }
    return (
      <Stack spacing={1.5} sx={{ pt: 1.5 }}>
        {phone && question(proposal)}
        <Stack direction="row" useFlexGap sx={{ gap: 1.5, flexWrap: 'wrap' }}>
          <Button variant="outlined" color="inherit" startIcon={<EditOutlinedIcon />} aria-label={`Edit ${proposal.name}`} onClick={() => edit(proposal)} sx={action}>
            Edit
          </Button>
          <Button color="inherit" disabled={busy} aria-label={`Do not add ${proposal.name}`} onClick={() => void reject(proposal)} sx={action}>
            Do not add
          </Button>
        </Stack>
      </Stack>
    );
  };

  const list = (
    <Box component="ul" aria-label="What I found" sx={{ listStyle: 'none', m: 0, p: 0 }}>
      {listed.map((proposal) => (
        <ProposalRow
          key={proposal.id}
          proposal={proposal}
          photo={capture.photos.find((each) => each.id === proposal.photoId)}
          selected={selected === proposal.id}
          compact={phone}
          onSelect={() => choose(proposal.id)}
        >
          {under(proposal)}
        </ProposalRow>
      ))}
    </Box>
  );

  const putIn = <WhereField label="Put them in" places={places} value={place} onChange={setWhere} known={capture.place} />;

  return (
    <Shell>
      {header(
        title,
        phone ? undefined : subtitle,
        !phone && (
          <>
            {retake}
            {addButton}
          </>
        ),
      )}
      {alerts}
      {addedList}
      {!canAdd && (
        <Alert severity="info" sx={{ mb: 2 }}>
          You can check what was found, but not add it.
        </Alert>
      )}
      {phone ? (
        <>
          {picture}
          <Box sx={{ mt: 2 }}>{list}</Box>
          <Box sx={{ borderTop: 1, borderColor: 'divider', pt: 1.5 }}>
            {placeOpen || !path || place.unresolved ? (
              putIn
            ) : (
              <Button color="inherit" startIcon={<PlaceOutlinedIcon />} aria-label={`Put them in: ${path.join(', ')}. Change`} onClick={() => setPlaceOpen(true)} sx={{ ...action, color: 'text.secondary' }}>
                {path.join(', ')}
              </Button>
            )}
          </Box>
          {bottomBar}
        </>
      ) : (
        <Box sx={{ display: 'grid', gap: 3, alignItems: 'start', gridTemplateColumns: { xs: '1fr', md: 'minmax(0, 6fr) minmax(0, 5fr)' } }}>
          <Stack spacing={3} sx={{ minWidth: 0 }}>
            {picture}
            {asking && editing?.id !== asking.id && question(asking)}
          </Stack>
          <Paper variant="outlined" sx={{ ...card, minWidth: 0 }}>
            <Typography variant="h6" component="h2" sx={{ mb: 2 }}>
              What I found
            </Typography>
            {list}
            <Box sx={{ borderTop: 1, borderColor: 'divider', pt: 3 }}>{putIn}</Box>
          </Paper>
        </Box>
      )}
    </Shell>
  );
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <Container maxWidth="xl" sx={{ py: { xs: 0, sm: 4 }, px: { xs: 0, sm: 2 } }}>
      {children}
    </Container>
  );
}
