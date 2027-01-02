// `/capture/:id` of a receipt or order: the purchase on top, then its lines.
// Nothing is saved until "Add"; the server decides every rule.
import { useRef, useState } from 'react';
import { Alert, Box, Button, Checkbox, CircularProgress, LinearProgress, Link, Paper, Stack, Typography } from '@mui/material';
import CheckIcon from '@mui/icons-material/Check';
import PlaceOutlinedIcon from '@mui/icons-material/PlaceOutlined';
import { usePlatformHost } from '@marinoscar/platform-web/core';
import { Link as RouterLink } from 'react-router-dom';

import { newKey } from '../../inventory/movementApi';
import { createPurchase } from '../../inventory/purchaseApi';
import { errorMessage } from '../../properties/errors';
import {
  acceptDocument,
  answerSame,
  dismissFailed,
  rejectProposal,
  retryCapture,
  setCapturePlace,
  setCapturePurpose,
  undoAccept,
  updateDocument,
  updateProposal,
  type Capture,
  type DocumentHeader,
  type Proposal,
} from '../api';
import { count, failureText } from '../display';
import { action, card, PageHeader, Shell } from '../review/Shell';
import type { ReviewState } from '../review/useReview';
import { WhereField, type WhereValue } from '../WhereField';
import { DocumentPanel } from './DocumentPanel';
import { HeaderCard } from './HeaderCard';
import { LineDialog } from './LineDialog';
import { LineLookup } from './LineLookup';
import { howMany, money, titleOf } from './words';

const NOTHING: DocumentHeader = { seller: null, orderNumber: null, invoiceNumber: null, purchasedOn: null, currency: null, total: null, returnBy: null };

export function InvoiceReview({ r }: { r: ReviewState }) {
  const { api } = usePlatformHost();
  const { capture, show } = r;
  const info = capture.invoice!;
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Lines ticked or unticked against how they start. */
  const [flipped, setFlipped] = useState<ReadonlySet<string>>(new Set());
  const [openId, setOpenId] = useState<string | null>(null);
  const [choosing, setChoosing] = useState(false);
  const attempt = useRef<{ of: string; key: string } | null>(null);

  const run = async (work: () => Promise<Capture>) => {
    setBusy(true);
    setFailure(null);
    try {
      show(await work());
    } catch (e) {
      setFailure(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const open = capture.proposals.filter((each) => (each.status === 'ready' || each.status === 'needs_answer') && each.line);
  const recorded = info.recorded;
  const there = (each: Proposal) => Boolean(recorded?.lines.includes(each.line!.text));
  const ticked = (each: Proposal) => !there(each) && (each.line!.kind === 'item') !== flipped.has(each.id);
  const chosen = open.filter(ticked);
  const candidate = (each: Proposal) => each.productId ?? each.match?.candidates[0]?.productId ?? null;
  const owned = (each: Proposal) => info.owned[candidate(each) ?? ''];
  const unanswered = chosen.some((each) => each.status === 'needs_answer' || (owned(each) && each.line!.same === null));
  const added = capture.proposals.filter((each) => each.status === 'accepted').length;

  const add = (proposalIds: string[]) =>
    run(async () => {
      const input = { proposalIds, ...(recorded ? { purchaseId: recorded.purchaseId } : {}) };
      const of = JSON.stringify(input);
      // The same press again is the same add, not a second one.
      if (attempt.current?.of !== of) attempt.current = { of, key: newKey() };
      const answer = await acceptDocument(api, capture.id, input, attempt.current.key);
      attempt.current = null;
      return answer.capture;
    });

  const head = (subtitle: string, actions?: React.ReactNode) => <PageHeader title={titleOf(capture)} subtitle={subtitle} actions={actions} />;
  const things = (
    <Button color="inherit" disabled={busy} onClick={() => void run(() => setCapturePurpose(api, capture.id, 'items'))} sx={action}>
      These are things, not a receipt
    </Button>
  );

  if (capture.status === 'processing') {
    const { donePhotos, totalPhotos } = capture.progress;
    return (
      <Shell>
        <PageHeader title="Reading the document" />
        <Paper variant="outlined" sx={{ ...card, textAlign: 'center' }}>
          <Stack spacing={2} sx={{ alignItems: 'center' }} role="status">
            <CircularProgress aria-label="Working" />
            <Typography>
              {donePhotos} of {count(totalPhotos, 'part', 'parts')} read. {count(capture.progress.found, 'line', 'lines')} so far.
            </Typography>
            <Typography color="text.secondary">You can leave this screen. It keeps going, and you find it again under To review.</Typography>
          </Stack>
          <LinearProgress variant="determinate" value={totalPhotos ? (donePhotos / totalPhotos) * 100 : 0} aria-label="Progress" sx={{ mt: 2 }} />
        </Paper>
      </Shell>
    );
  }

  const failed = capture.groups.filter((group) => group.status === 'failed');
  // Nothing could be read (AI off, say): the document is stored, and the purchase can be typed.
  if (capture.status === 'failed') {
    return (
      <Shell>
        <TypedPurchase capture={capture} reason={failureText(failed[0]?.failureCode ?? capture.failureCode)} onRetry={() => void run(() => retryCapture(api, capture.id))} />
        {failure && <Alert severity="error">{failure}</Alert>}
      </Shell>
    );
  }

  const opened = open.find((each) => each.id === openId);
  const label = recorded ? `Add ${chosen.length} to that purchase` : chosen.length ? `Add ${chosen.length} to inventory` : 'Save the purchase';
  const button = (
    <Button variant="contained" size="large" startIcon={<CheckIcon />} disabled={busy || unanswered || (recorded !== null && chosen.length === 0) || (info.purchaseId !== null && chosen.length === 0)} onClick={() => void add(chosen.map((each) => each.id))} sx={{ minHeight: 52, borderRadius: 3 }}>
      {label}
    </Button>
  );
  const total = chosen.reduce((sum, each) => sum + each.quantity, 0);
  const subtitle = `${count(open.length, 'thing', 'things')} found, ${total} to count. Nothing is saved until you add it.`;
  const extra = info.extras.reduce((sum, each) => sum + each.amount, 0);

  return (
    <Shell>
      {head(subtitle, button)}
      {failure && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {failure}
        </Alert>
      )}
      {failed.length > 0 && (
        <Alert
          severity="warning"
          sx={{ mb: 2 }}
          action={
            <>
              <Button color="inherit" onClick={() => void run(() => retryCapture(api, capture.id))} sx={action}>
                Try again
              </Button>
              <Button color="inherit" onClick={() => void run(() => dismissFailed(api, capture.id))} sx={action}>
                Dismiss
              </Button>
            </>
          }
        >
          {count(failed.length, 'part', 'parts')} could not be read. {failureText(failed[0]!.failureCode)}
        </Alert>
      )}
      {recorded && (
        <Alert
          severity="warning"
          sx={{ mb: 2 }}
          action={
            <Button color="inherit" disabled={busy} onClick={() => void add([])} sx={action}>
              Only keep the document with it
            </Button>
          }
        >
          This purchase is already recorded. Its things are not added twice.
        </Alert>
      )}
      {added > 0 && (
        <Alert
          severity="success"
          sx={{ mb: 2 }}
          action={capture.accepts
            .filter((each) => !each.undoneAt)
            .slice(-1)
            .map((each) => (
              <Button key={each.id} color="inherit" disabled={busy} onClick={() => void run(() => undoAccept(api, capture.id, each.id))} sx={action}>
                Undo
              </Button>
            ))}
        >
          {added} added. <Button component={RouterLink} to="/inventory" color="inherit" sx={action}>Inventory</Button>
        </Alert>
      )}
      <Box sx={{ display: 'grid', gap: 3, gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 2fr) minmax(0, 3fr)' }, alignItems: 'start' }}>
        <DocumentPanel capture={capture} />
        <Stack spacing={3}>
          <HeaderCard info={info} onSave={(patch) => void run(() => updateDocument(api, capture.id, patch))} />
          <Paper variant="outlined" sx={card}>
            <Typography variant="h6" component="h2" sx={{ mb: 1 }}>
              Where does it all go?
            </Typography>
            <Stack direction="row" sx={{ alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
              <PlaceOutlinedIcon color={capture.place ? 'primary' : 'warning'} />
              <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                <Typography sx={{ fontWeight: 700 }}>{capture.place ? capture.place.path.join(', ') : 'No place yet'}</Typography>
                {!capture.place && (
                  <Typography variant="body2" color="text.secondary">
                    <Link component={RouterLink} to="/put-away" color="inherit">
                      Put them away later
                    </Link>
                  </Typography>
                )}
              </Box>
              <Button variant="outlined" color="inherit" onClick={() => setChoosing((was) => !was)} sx={action}>
                {capture.place ? 'Change' : 'Choose a place'}
              </Button>
            </Stack>
            {choosing && (
              <Box sx={{ mt: 2 }}>
                <WhereField
                  label="Where does it all go? (optional)"
                  places={r.places}
                  known={capture.place}
                  value={{ placeId: capture.placeId, unresolved: false }}
                  onChange={(value: WhereValue) => {
                    if (value.unresolved || value.placeId === capture.placeId) return;
                    setChoosing(false);
                    void run(() => setCapturePlace(api, capture.id, value.placeId));
                  }}
                />
              </Box>
            )}
          </Paper>
          <Paper variant="outlined" sx={card}>
            <Typography variant="h6" component="h2" sx={{ mb: 1 }}>
              Things
            </Typography>
            <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
              {open.map((each) => {
                const one = owned(each);
                return (
                  <Box component="li" key={each.id} aria-label={each.name} sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5, py: 1.5, borderTop: 1, borderColor: 'divider' }}>
                    {(each.line!.kind !== 'item' || there(each)) && (
                      <Checkbox
                        checked={ticked(each)}
                        disabled={there(each)}
                        slotProps={{ input: { 'aria-label': `Add ${each.name}` } }}
                        onChange={() => setFlipped((was) => (was.has(each.id) ? new Set([...was].filter((id) => id !== each.id)) : new Set([...was, each.id])))}
                      />
                    )}
                    <Box sx={{ width: 28, height: 28, borderRadius: '50%', display: 'grid', placeItems: 'center', bgcolor: 'primary.main', color: 'primary.contrastText', fontWeight: 800, fontSize: 13 }}>
                      {each.position}
                    </Box>
                    <Box sx={{ flex: '1 1 180px', minWidth: 0 }}>
                      <Button color="inherit" onClick={() => setOpenId(each.id)} sx={{ minHeight: 44, textAlign: 'left', justifyContent: 'flex-start', textTransform: 'none', p: 0, fontWeight: 700 }}>
                        {each.name}
                      </Button>
                      <Typography variant="body2" color="text.secondary">
                        {there(each)
                          ? 'Already on that purchase'
                          : one
                            ? each.line!.same === null
                              ? `Same as the one ${one.place ? `in ${one.place}` : 'you have'}?`
                              : each.line!.same
                                ? 'The one you have: only the purchase is added'
                                : 'Another one'
                            : each.product
                              ? `You have ${each.product.held}, this makes ${each.product.held + each.quantity}`
                              : 'New'}
                      </Typography>
                      {each.line!.reason && (
                        <Typography variant="body2" color="text.secondary">
                          {each.line!.reason}
                        </Typography>
                      )}
                      <LineLookup r={r} proposal={each} where="row" />
                      {each.question && (
                        <Stack direction="row" useFlexGap sx={{ gap: 1, flexWrap: 'wrap', alignItems: 'center', mt: 1 }}>
                          <Typography sx={{ color: 'warning.main', fontWeight: 700 }}>{each.question.text}</Typography>
                          {each.question.options.map((option) => (
                            <Button key={option.id} variant="outlined" color="inherit" disabled={busy} onClick={() => void run(() => updateProposal(api, each.id, { answer: { optionId: option.id } }))} sx={action}>
                              {option.label}
                            </Button>
                          ))}
                        </Stack>
                      )}
                    </Box>
                    <Typography sx={{ fontWeight: 700 }}>{money(each.line!.amount, info.currency) || 'No price'}</Typography>
                    {one && (
                      <>
                        <Button variant={each.line!.same === true ? 'contained' : 'outlined'} aria-pressed={each.line!.same === true} disabled={busy} onClick={() => void run(() => answerSame(api, each.id, true))} sx={action}>
                          Yes, same one
                        </Button>
                        <Button variant={each.line!.same === false ? 'contained' : 'outlined'} color="inherit" aria-pressed={each.line!.same === false} disabled={busy} onClick={() => void run(() => answerSame(api, each.id, false))} sx={action}>
                          No, add another
                        </Button>
                      </>
                    )}
                    <Button variant="outlined" color="inherit" startIcon={each.place ? <PlaceOutlinedIcon /> : undefined} onClick={() => setOpenId(each.id)} sx={action}>
                      {each.place ? `${howMany(each)}, ${each.place.path.at(-1)}` : howMany(each)}
                    </Button>
                  </Box>
                );
              })}
            </Box>
            {info.extras.length > 0 && (
              <Stack direction="row" sx={{ alignItems: 'center', gap: 1, borderTop: 1, borderColor: 'divider', pt: 1 }}>
                <Checkbox checked={false} disabled slotProps={{ input: { 'aria-label': 'Left out' } }} />
                <Typography color="text.secondary" sx={{ flexGrow: 1 }}>
                  {info.extras.map((each) => each.label).join(' and ')}, left out of your things
                </Typography>
                <Typography color="text.secondary">{money(extra, info.currency)}</Typography>
              </Stack>
            )}
          </Paper>
          <Box>{things}</Box>
        </Stack>
      </Box>
      {opened && (
        <LineDialog
          r={r}
          proposal={opened}
          currency={info.currency}
          places={r.places}
          onClose={() => setOpenId(null)}
          onSave={(patch) => void run(() => updateProposal(api, opened.id, patch))}
          onRemove={() => {
            setOpenId(null);
            void run(() => rejectProposal(api, opened.id));
          }}
        />
      )}
    </Shell>
  );
}

/** The document is kept; what it says is typed by hand. */
function TypedPurchase({ capture, reason, onRetry }: { capture: Capture; reason: string; onRetry: () => void }) {
  const { api } = usePlatformHost();
  const [typed, setTyped] = useState<DocumentHeader>(NOTHING);
  const [saved, setSaved] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const save = async () => {
    setFailure(null);
    const given = Object.fromEntries(Object.entries(typed).filter(([, value]) => value !== null));
    try {
      await createPurchase(api, { ...given, evidenceIds: capture.photos.map((photo) => photo.evidenceId) });
      setSaved(true);
    } catch (e) {
      setFailure(errorMessage(e));
    }
  };
  return (
    <>
      <PageHeader title="Your document is kept" subtitle={`${reason} You can type the purchase.`} />
      <Stack spacing={2}>
        <DocumentPanel capture={capture} />
        <HeaderCard info={typed} onSave={(patch) => setTyped((was) => ({ ...was, ...patch }))} />
        {failure && <Alert severity="error">{failure}</Alert>}
        {saved ? (
          <Alert severity="success">The purchase is saved.</Alert>
        ) : (
          <Stack direction="row" useFlexGap sx={{ gap: 1.5, flexWrap: 'wrap' }}>
            <Button variant="contained" onClick={() => void save()} sx={action}>
              Save the purchase
            </Button>
            <Button color="inherit" onClick={onRetry} sx={action}>
              Try reading again
            </Button>
          </Stack>
        )}
      </Stack>
    </>
  );
}
