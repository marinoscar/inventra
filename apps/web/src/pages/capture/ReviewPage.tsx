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
import { attributeRows, dateLabel, saveErrors, type FieldErrors } from '../inventory/itemApi';
import { newKey } from '../inventory/movementApi';
import { useUploadQueue, type Evidence } from '../../uploads/useUploadQueue';
import { errorMessage } from '../properties/errors';
import { propertyUrl } from '../properties/tree';
import {
  acceptProposals,
  getCapture,
  movePhoto,
  readLabelPhoto,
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
import { count, failureText, isArchived, isDoubtful, isLikely, isOpen, isReading, needsYou, photoNumber, placeOf, onLabel, savedName, unassigned } from './display';
import { draftOf, hasChanges, patchOf, type Draft } from './draft';
import { AddPhotoTile } from './AddPhotoTile';
import { ItemCard } from './ItemCard';
import { MovePhotoDialog } from './MovePhotoDialog';
import { PhotoButton } from './PhotoButton';
import { PhotoWithBoxes } from './PhotoWithBoxes';
import { PlaceReview } from './PlaceReview';
import { CategorySelect, PlaceOverride, ProposalEditor, QuantityInput } from './ProposalEditor';
import { ProposalRow } from './ProposalRow';
import { LabelStatus, QuestionCard, type LabelState } from './QuestionCard';
import { rememberPlace, usePlaces } from './usePlaces';
import { WhereField, type WhereValue } from './WhereField';

const action = { minHeight: 44 } as const;
const card = { p: { xs: 2, sm: 3 }, borderRadius: 3 } as const;
/** How long a typed place rests before it is saved. */
const PLACE_SAVE_MS = 500;
const POLL_MS = [1500, 2000, 3000, 5000];
/** The tile that adds a photo to an item goes once it has this many. */
const MAX_ITEM_PHOTOS = 10;

/** What the person typed for one row and has not saved. */
interface Edits {
  /** Only the values that differ from the server's, so a later change there is not typed over. */
  changes: Partial<Draft>;
  /** The person chose "Something else": saving is the answer. */
  other: boolean;
}

const differing = (proposal: Proposal, draft: Draft): Partial<Draft> => {
  const server = draftOf(proposal);
  return Object.fromEntries(Object.entries(draft).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(server[key as keyof Draft])));
};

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
  const [edits, setEdits] = useState<Record<string, Edits>>({});
  /** The row whose fields are shown. Closing it keeps what was typed. */
  const [openId, setOpenId] = useState<string | null>(null);
  /** Why the server would not take a row, by proposal. */
  const [marked, setMarked] = useState<Record<string, string>>({});
  const [where, setWhere] = useState<WhereValue | null>(null);
  const [placeOpen, setPlaceOpen] = useState(false);
  /** The photo being moved, and the ready items the person unticked. */
  const [moving, setMoving] = useState<string | null>(null);
  const [skipped, setSkipped] = useState<string[]>([]);
  const keys = useRef<{ of: string; key: string } | null>(null);
  /** The place typed and not yet sent, and the request that sends it. */
  const placeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const placeSending = useRef<Promise<void>>(Promise.resolve());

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
  const polling = processing || Boolean(capture?.proposals.some((each) => isOpen(each) && (each.labelReading === 'reading' || isReading(each))));
  useEffect(() => {
    if (!polling) return;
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
  }, [api, id, polling, show]);

  const place: WhereValue = where ?? { placeId: capture?.placeId ?? null, unresolved: false };

  const savePlace = useCallback(
    (placeId: string | null) => {
      rememberPlace(placeId);
      const sent = setCapturePlace(api, id, placeId).then(show);
      placeSending.current = sent.catch(() => undefined);
      return sent;
    },
    [api, id, show],
  );

  // "Put them in" is kept by the server, so leaving and coming back keeps it.
  const unsentPlace = where && !where.unresolved && capture && where.placeId !== capture.placeId ? where.placeId : undefined;
  useEffect(() => {
    if (unsentPlace === undefined) return;
    placeTimer.current = setTimeout(() => {
      placeTimer.current = undefined;
      savePlace(unsentPlace).catch((e: unknown) => setFailure(errorMessage(e)));
    }, PLACE_SAVE_MS);
    return () => clearTimeout(placeTimer.current);
  }, [unsentPlace, savePlace]);

  /** Marks the rows an error is about, when it says which. */
  const mark = (e: unknown, now: Capture | null, message: string) => {
    if (!isPlatformApiError(e)) return;
    const details = (e.details ?? {}) as { proposalId?: string; productId?: string; placeId?: string };
    const about = (now?.proposals ?? []).filter(
      (each) =>
        isOpen(each) &&
        (details.proposalId
          ? each.id === details.proposalId
          : details.productId
            ? each.productId === details.productId
            : details.placeId
              ? each.placeId === details.placeId
              : e.code === 'PRODUCT_ARCHIVED' && isArchived(each)),
    );
    setMarked(Object.fromEntries(about.map((each) => [each.id, message])));
    if (about[0]) setSelected(about[0].id);
  };

  /** A refused change: what is wrong, and the capture as it is now. */
  const refused = async (e: unknown, proposalIds: string[] = []) => {
    const code = isPlatformApiError(e) ? e.code : undefined;
    if (code === 'PROPOSAL_STATE' || code === 'CAPTURE_STATE' || code === 'PRODUCT_ARCHIVED' || code === 'PHOTOS_BEING_READ') {
      const now = await getCapture(api, id).catch(() => null);
      if (now) show(now);
      const decided = proposalIds.filter((each) => now?.proposals.some((found) => found.id === each && !isOpen(found)));
      setEdits((all) => Object.fromEntries(Object.entries(all).filter(([each]) => !decided.includes(each))));
      const message = decided.length ? 'Someone else already decided this one. This is how it is now.' : errorMessage(e);
      setFailure(message);
      mark(e, now ?? capture, errorMessage(e));
      return;
    }
    const { fields, message } = saveErrors(e);
    setFieldErrors(fields);
    const listed = Object.entries(fields)
      .map(([path, text]) => `${path}: ${text}`)
      .join('. ');
    const text = message ?? (listed || errorMessage(e));
    setFailure(text);
    mark(e, capture, text);
  };

  const clear = () => {
    setFailure(null);
    setNotice(null);
    setFieldErrors({});
    setMarked({});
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

  // ------------------------------------------------------------ Photo of a label

  const [labels, setLabels] = useState<Record<string, { itemId: string; sending: boolean; error?: string }>>({});
  const itemOf = useRef(new Map<File, string>());
  const uploads = useUploadQueue({
    onSaved: (evidence: Evidence, file: File) => {
      const proposalId = itemOf.current.get(file);
      itemOf.current.delete(file);
      if (!proposalId) return;
      const done = (error?: string) => setLabels((all) => ({ ...all, [proposalId]: { ...all[proposalId]!, sending: false, error } }));
      readLabelPhoto(api, proposalId, evidence.id).then(
        (next) => {
          show(next);
          done();
        },
        (e: unknown) => done(errorMessage(e)),
      );
    },
  });

  const sendLabel = (proposal: Proposal, file: File) => {
    itemOf.current.set(file, proposal.id);
    const [itemId] = uploads.add([file]);
    setLabels((all) => ({ ...all, [proposal.id]: { itemId: itemId!, sending: true } }));
  };

  // A photo that did not go up is said on its card and dropped: choosing again is the retry.
  const { items: sent, cancel } = uploads;
  useEffect(() => {
    for (const item of sent.filter((each) => each.status === 'failed')) {
      const message = `The photo was not sent. ${item.error ?? ''}`.trim();
      setLabels((all) =>
        Object.fromEntries(Object.entries(all).map(([key, mine]) => [key, mine.itemId === item.id ? { ...mine, sending: false, error: message } : mine])),
      );
      cancel(item.id);
    }
  }, [sent, cancel]);

  const labelOf = (proposal: Proposal): LabelState => {
    const mine = labels[proposal.id];
    if (mine?.sending) return { state: 'sending' };
    if (mine?.error) return { state: 'failed', message: mine.error };
    return { state: proposal.labelReading };
  };

  // ------------------------------------------------------------------ The rows

  const proposals = capture?.proposals.filter((each) => each.status !== 'rejected') ?? [];
  const open = proposals.filter(isOpen);
  // The API takes nothing into an archived item, so those wait for the person too.
  const addable = open.filter((each) => each.status === 'ready' && !isArchived(each) && !isReading(each));
  /** One thing found: a filled-in form instead of a list. */
  const single = proposals.length === 1 && open.length === 1;
  const one = single ? open[0]! : null;
  /** Several photos: the items are shown with theirs. One photo keeps the boxes. */
  const several = (capture?.photos.length ?? 0) > 1;
  const grouped = several && !one;
  // Only the grouped cards have a tick to take an item out.
  const ready = grouped ? addable.filter((each) => !skipped.includes(each.id)) : addable;

  const draftFor = (proposal: Proposal): Draft => ({ ...draftOf(proposal), ...edits[proposal.id]?.changes });
  const dirty = (proposal: Proposal) => Boolean(edits[proposal.id]) && hasChanges(proposal, draftFor(proposal));
  const forget = (proposalId: string) => {
    setEdits(({ [proposalId]: _gone, ...rest }) => rest);
    setOpenId((now) => (now === proposalId ? null : now));
  };
  const edit = (proposal: Proposal, other = false) => {
    setFieldErrors({});
    setSelected(proposal.id);
    setOpenId(proposal.id);
    setEdits((all) => ({ ...all, [proposal.id]: { changes: all[proposal.id]?.changes ?? {}, other: other || Boolean(all[proposal.id]?.other) } }));
  };
  const change = (proposal: Proposal, draft: Draft) =>
    setEdits((all) => ({ ...all, [proposal.id]: { changes: differing(proposal, draft), other: Boolean(all[proposal.id]?.other) } }));

  const save = async (proposal: Proposal) => {
    const other = edits[proposal.id]?.other;
    const patch: ProposalPatch = { ...patchOf(proposal, draftFor(proposal)), ...(other ? { answer: { other: true } as const } : {}) };
    if (Object.keys(patch).length === 0) return forget(proposal.id);
    if (await run(() => updateProposal(api, proposal.id, patch), [proposal.id])) {
      forget(proposal.id);
      setNotice('Saved.');
    }
  };

  /**
   * What is still being typed is saved first, so the server keeps it when items
   * are read again, joined or added. An answer not yet given stays on its row.
   */
  const saveDrafts = async (saving: (proposalId: string | null) => void) => {
    for (const proposal of open) {
      if (edits[proposal.id]?.other || !dirty(proposal)) continue;
      saving(proposal.id);
      show(await updateProposal(api, proposal.id, patchOf(proposal, draftFor(proposal))));
      forget(proposal.id);
    }
    saving(null);
  };

  const answer = async (proposal: Proposal, optionId: string) => {
    const choice = proposal.question?.kind === 'choice';
    const work = async () => {
      // A question about photos may join or split items.
      if (!choice) await saveDrafts(() => undefined);
      return updateProposal(api, proposal.id, { answer: { optionId } });
    };
    if (await run(work, [proposal.id])) setNotice(choice ? `${proposal.name} is ready to add.` : 'Answered.');
  };

  const move = async (photoId: string, input: { proposalIds: string[]; somethingElse?: boolean }) => {
    const work = async () => {
      await saveDrafts(() => undefined);
      return movePhoto(api, id, photoId, input);
    };
    if (await run(work, open.map((each) => each.id))) {
      setMoving(null);
      setSelected(null);
      setPhotoId(null);
      setNotice(input.proposalIds.length || input.somethingElse ? 'Photo moved.' : 'Photo removed.');
    }
  };

  const different = async (proposal: Proposal) => {
    if (await run(() => updateProposal(api, proposal.id, { productId: null }), [proposal.id])) setNotice(`${proposal.name} will be added as a new item.`);
  };

  const reject = async (proposal: Proposal) => {
    if (await run(() => rejectProposal(api, proposal.id), [proposal.id])) {
      forget(proposal.id);
      setNotice(`${proposal.name} will not be added.`);
    }
  };

  const add = async () => {
    const ids = ready.map((each) => each.id);
    setBusy(true);
    clear();
    let saving: string | null = null;
    try {
      // The place goes first: a save still waiting is sent now, one on its way is waited for.
      if (placeTimer.current !== undefined && unsentPlace !== undefined) {
        clearTimeout(placeTimer.current);
        placeTimer.current = undefined;
        await savePlace(unsentPlace);
      } else await placeSending.current;
      await saveDrafts((proposalId) => {
        saving = proposalId;
      });
      setOpenId(null);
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
      await refused(e, saving ? [saving] : ids);
      if (saving) {
        const message = errorMessage(e);
        setMarked({ [saving]: message });
        setSelected(saving);
        setOpenId(saving);
      }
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

  // A photo keeps its number when another leaves, so "of N" is said only while they still run from 1 to N.
  const inOrder = capture.photos.every((each, index) => each.position === index + 1);
  const photoAlt = ({ position }: { position: number }) =>
    capture.photos.length > 1 ? `Photo ${position}${inOrder ? ` of ${capture.photos.length}` : ''}` : 'Your photo';
  const strip = capture.photos.length > 1 && (
    <Box role="group" aria-label="Photos" sx={{ display: 'flex', gap: 1, overflowX: 'auto', py: 1.5, px: 0.5 }}>
      {capture.photos.map((each) => (
        <ButtonBase
          key={each.id}
          focusRipple
          aria-label={photoAlt(each)}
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
        alt={photoAlt(photo)}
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
        {items.length === 1 ? savedName(items[0]!) : count(items.length, 'item', 'items')}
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
              {savedName(item)}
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
    ? several
      ? 'Add to inventory'
      : path
        ? `Save in ${path.at(-1)}`
        : 'Save'
    : grouped
      ? `Add ${ready.length} ready`
      : `Add ${ready.length} ready ${ready.length === 1 ? 'item' : 'items'}`;
  const addButton = canAdd && (
    <Button
      variant="contained"
      startIcon={phone && !several ? undefined : <CheckIcon />}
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
      <Button variant="outlined" disabled={busy} onClick={() => void save(proposal)} sx={action}>
        {edits[proposal.id]?.other ? 'Save answer' : 'Save changes'}
      </Button>
      <Button color="inherit" onClick={() => forget(proposal.id)} sx={action}>
        Cancel
      </Button>
      <Button color="inherit" disabled={busy} onClick={() => void reject(proposal)} sx={action}>
        Do not add this
      </Button>
    </Stack>
  );

  const question = (proposal: Proposal, embedded = false) =>
    proposal.question && (
      <QuestionCard
        embedded={embedded}
        proposal={proposal}
        busy={busy}
        onAnswer={(optionId) => void answer(proposal, optionId)}
        onOther={() => edit(proposal, true)}
        label={labelOf(proposal)}
        onPhoto={canAdd ? (file) => sendLabel(proposal, file) : undefined}
      />
    );

  /** A match to look at: say so, one tap from a new item. */
  const doubt = (proposal: Proposal) =>
    isDoubtful(proposal) && (
      <Stack direction="row" useFlexGap sx={{ gap: 1.5, flexWrap: 'wrap' }}>
        <Button variant="outlined" color="inherit" disabled={busy} aria-label={`It is different: ${proposal.name}`} onClick={() => void different(proposal)} sx={action}>
          It is different
        </Button>
        {isArchived(proposal) && (
          <Button color="inherit" component={RouterLink} to={`/inventory/products/${proposal.product!.id}`} sx={action}>
            Open {proposal.product!.name}
          </Button>
        )}
      </Stack>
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
      {!grouped && (
      <Button
        variant="outlined"
        color="inherit"
        startIcon={<EditOutlinedIcon />}
        aria-expanded={Boolean(openId)}
        onClick={() => {
          if (openId) return setOpenId(null);
          const target = open.find((each) => each.id === selected) ?? open[0]!;
          edit(target);
        }}
        sx={{ minHeight: 52, borderRadius: 3, px: 3 }}
      >
        Edit
      </Button>
      )}
      {addButton}
    </Box>
  );

  const movingPhoto = capture.photos.find((each) => each.id === moving);
  const mover = movingPhoto && (
    <MovePhotoDialog
      key={movingPhoto.id}
      capture={capture}
      photo={movingPhoto}
      busy={busy}
      failure={failure}
      onClose={() => setMoving(null)}
      onMove={(input) => void move(movingPhoto.id, input)}
    />
  );

  const loose = unassigned(capture);
  const leftOver = loose.length > 0 && (
    <Paper component="section" variant="outlined" aria-labelledby="loose-photos" sx={{ ...card, my: 2 }}>
      <Typography id="loose-photos" component="h2" sx={{ fontWeight: 700 }}>
        {count(loose.length, 'photo', 'photos')} with no item
      </Typography>
      <Typography color="text.secondary" sx={{ mb: 1 }}>
        {loose.length === 1 ? 'Tap it to say what it shows. It is not added otherwise.' : 'Tap one to say what it shows. They are not added otherwise.'}
      </Typography>
      <Box role="group" aria-label="Photos with no item" sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
        {loose.map((each) => (
          <PhotoButton key={each.id} photo={each} box={null} label={`Photo ${each.position}, with no item. Move this photo`} onClick={() => setMoving(each.id)} />
        ))}
      </Box>
    </Paper>
  );

  // ---------------------------------------------------------- One thing

  if (one) {
    const draft = draftFor(one);
    const expanded = openId === one.id;
    const madeBy = [one.brand, one.model].filter(Boolean).join(' ');
    const rows = [
      { label: 'Brand and model', value: madeBy, edited: one.editedFields.some((field) => field === 'brand' || field === 'model'), fields: ['model', 'brand'] },
      ...attributeRows(one).map((row) => ({ label: row.label, value: row.value, edited: one.editedFields.includes(row.field), fields: [row.field.replace(/^attributes\./, 'attr:')] })),
      { label: 'Good for', value: one.usedFor ?? '', edited: one.editedFields.includes('usedFor'), fields: [] },
      ...one.extraDetails.map((row) => ({ label: row.label, value: row.value, edited: one.editedFields.includes('extraDetails'), fields: [`extra:${row.label}`] })),
      ...(several && one.expiresOn ? [{ label: 'Best by', value: dateLabel(one.expiresOn), edited: one.editedFields.includes('expiresOn'), fields: ['expiresOn'] }] : []),
    ].filter((row) => row.value);
    const read = (value: string) => onLabel(value, one.labelText);
    /** The photo a value was read from, unless the person has since changed it. */
    const from = (...fields: string[]) => {
      const source = one.sources.find((each) => fields.includes(each.field));
      const number = source && photoNumber(capture, source.photoId);
      return number ? `Photo ${number}` : null;
    };
    const mine = one.photos.flatMap(({ photoId, box }) => {
      const found = capture.photos.find((each) => each.id === photoId);
      return found ? [{ photo: found, box }] : [];
    });
    const shownPhoto = (mine.find((each) => each.photo.id === photoId) ?? mine[0])?.photo;
    // Several photos, or "One thing": its photos in a row, with a tile to add one.
    const gallery = several || capture.subject === 'one';
    const adding = labelOf(one).state === 'sending' || labelOf(one).state === 'reading';
    const photos = gallery && (
      <Box>
        {shownPhoto && <Picture picture={shownPhoto.picture} alt={`Photo ${photoNumber(capture, shownPhoto.id)}`} use="card" sx={{ borderRadius: '16px' }} />}
        {mine.length > 0 && (
          <Box role="group" aria-label="Photos" sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mt: 1 }}>
            {mine.map(({ photo: each }) => (
              // A tap shows it large; "Move this photo" below is for the one shown.
              <ButtonBase
                key={each.id}
                focusRipple
                aria-label={`Photo ${photoNumber(capture, each.id)}`}
                aria-pressed={each.id === shownPhoto?.id}
                onClick={() => setPhotoId(each.id)}
                onContextMenu={(event) => {
                  event.preventDefault();
                  setMoving(each.id);
                }}
                sx={{ borderRadius: '14px', p: '2px', border: 2, borderColor: each.id === shownPhoto?.id ? 'primary.main' : 'transparent', '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main' } }}
              >
                <Box component="span" aria-hidden sx={{ display: 'block' }}>
                  <Picture picture={each.picture} alt="" use="list" retry={false} sx={{ width: 56 }} />
                </Box>
              </ButtonBase>
            ))}
            {canAdd && mine.length < MAX_ITEM_PHOTOS && <AddPhotoTile disabled={busy || adding} onFile={(file) => sendLabel(one, file)} />}
          </Box>
        )}
        <Typography color="text.secondary" sx={{ mt: 1 }}>
          {count(mine.length, 'photo', 'photos')}, 1 item.{mine.length > 1 ? ' All stay with it.' : ''}
        </Typography>
        {shownPhoto && several && (
          <Button variant="text" color="inherit" onClick={() => setMoving(shownPhoto.id)} sx={{ ...action, textDecoration: 'underline', px: 0 }}>
            Move this photo
          </Button>
        )}
        {isReading(one) && (
          <Typography role="status" color="text.secondary">
            Reading the photos again
          </Typography>
        )}
        {one.photoReading === 'failed' && <Typography color="warning.main">The photos could not be read again. Check the details.</Typography>}
      </Box>
    );
    const where = (
      <>
        <WhereField label="Where does it go?" places={places} value={place} onChange={setWhere} known={capture.place} />
        {one.placeId && <Typography color="text.secondary">Goes in {one.place?.path.join(', ')} instead. Change it under Edit.</Typography>}
      </>
    );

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
                onClick={() => (expanded ? setOpenId(null) : edit(one))}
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
            {photos || picture}
            {question(one)}
            {!one.question && <LabelStatus label={labelOf(one)} asked={false} />}
          </Stack>
          <Stack spacing={2} sx={{ minWidth: 0 }}>
            {one.productId === null && (
              <TextField
                label="Name"
                value={draft.name}
                onChange={(event) => change(one, { ...draft, name: event.target.value })}
                error={Boolean(fieldErrors.name)}
                helperText={fieldErrors.name ?? (!one.editedFields.includes('name') && from('name') ? `Read from ${from('name')!.toLowerCase()}` : undefined)}
                fullWidth
                slotProps={{ htmlInput: { maxLength: 200 } }}
              />
            )}
            {!several && where}
            <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: one.productId ? '1fr' : '1fr 1fr' }}>
              {one.productId === null && <CategorySelect draft={draft} onChange={(next) => change(one, next)} errors={fieldErrors} />}
              <QuantityInput draft={draft} onChange={(next) => change(one, next)} errors={fieldErrors} />
            </Box>
            {one.product && (
              <Box>
                <Tag tone={isDoubtful(one) ? 'warning' : 'primary'}>{one.product.archived ? 'Archived item' : isLikely(one) ? 'Check' : 'Known item'}</Tag>
                <Typography color="text.secondary" sx={{ mt: 1, mb: isDoubtful(one) ? 1.5 : 0 }}>
                  {one.product.archived
                    ? `${one.product.name} is archived. Restore it, or say it is different.`
                    : `Adds to ${one.product.name}. You have ${one.product.held}.${one.match?.reason ? ` ${one.match.reason}.` : ''}`}
                </Typography>
                {doubt(one)}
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
                      {!row.edited && (from(...row.fields) ? <Tag tone="primary">{from(...row.fields)!}</Tag> : read(row.value) ? <Tag tone="primary">Label read</Tag> : <Tag tone="neutral">Suggested</Tag>)}
                    </Box>
                  </Box>
                ))}
              </Box>
            )}
            {several && where}
          </Stack>
        </Box>
        {leftOver}
        {bottomBar}
        {mover}
      </Shell>
    );
  }

  // ------------------------------------------- Several things, several photos

  if (grouped) {
    const putThem = <WhereField label="Put them in" places={places} value={place} onChange={setWhere} known={capture.place} />;
    return (
      <Shell>
        {header(
          `${count(capture.photos.length, 'photo', 'photos')}, ${count(proposals.length, 'thing', 'things')}`,
          phone ? undefined : subtitle,
          !phone && (
            <>
              {retake}
              {addButton}
            </>
          ),
        )}
        <Typography color="text.secondary" sx={{ mb: 2 }}>
          Photos of the same thing are together. Wrong? Hold a photo and move it.
        </Typography>
        {alerts}
        {addedList}
        {!canAdd && (
          <Alert severity="info" sx={{ mb: 2 }}>
            You can check what was found, but not add it.
          </Alert>
        )}
        <Box component="ul" aria-label="What I found" sx={{ m: 0, p: 0, display: 'grid', gap: 1.5, alignItems: 'start', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' } }}>
          {open.map((proposal) => {
            const expanded = selected === proposal.id;
            const blocked = !addable.includes(proposal);
            return (
              <ItemCard
                key={proposal.id}
                capture={capture}
                proposal={proposal}
                checked={!blocked && !skipped.includes(proposal.id)}
                blocked={blocked}
                onCheck={(checked) => setSkipped((all) => (checked ? all.filter((each) => each !== proposal.id) : [...all, proposal.id]))}
                expanded={expanded}
                onExpand={() => setSelected(expanded ? null : proposal.id)}
                onPhoto={(next) => {
                  setFailure(null);
                  setMoving(next);
                }}
                error={marked[proposal.id]}
                unsaved={dirty(proposal) && !(openId === proposal.id && expanded)}
              >
                {proposal.question && openId !== proposal.id && <Box sx={{ mt: 2 }}>{question(proposal, true)}</Box>}
                {!proposal.question && labelOf(proposal).state && (
                  <Box sx={{ mt: 1.5 }}>
                    <LabelStatus label={labelOf(proposal)} />
                  </Box>
                )}
                {openId !== proposal.id && isDoubtful(proposal) && <Box sx={{ mt: 1.5 }}>{doubt(proposal)}</Box>}
                {expanded && (
                  <Box sx={{ mt: 2 }}>
                    {openId === proposal.id ? (
                      <>
                        {editor(proposal)}
                        {savers(proposal)}
                      </>
                    ) : (
                      <Stack direction="row" useFlexGap sx={{ gap: 1.5, flexWrap: 'wrap' }}>
                        <Button variant="outlined" color="inherit" startIcon={<EditOutlinedIcon />} aria-label={`Edit ${proposal.name}`} onClick={() => edit(proposal)} sx={action}>
                          Edit
                        </Button>
                        <Button color="inherit" disabled={busy} aria-label={`Do not add ${proposal.name}`} onClick={() => void reject(proposal)} sx={action}>
                          Do not add
                        </Button>
                      </Stack>
                    )}
                  </Box>
                )}
              </ItemCard>
            );
          })}
        </Box>
        {leftOver}
        <Box sx={{ mt: 3 }}>{putThem}</Box>
        {bottomBar}
        {mover}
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
    if (openId === proposal.id) {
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
        {!proposal.question && <LabelStatus label={labelOf(proposal)} />}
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
          error={marked[proposal.id]}
          unsaved={dirty(proposal) && !(openId === proposal.id && selected === proposal.id)}
          actions={openId !== proposal.id && doubt(proposal)}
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
            {asking && openId !== asking.id && question(asking)}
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
