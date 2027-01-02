// "Still missing", "Add to this" and the review of what added files say
// (docs/images/mock/phone-update-add.png, phone-update-review.png).
import { useCallback, useEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { Alert, Box, Button, ButtonBase, Checkbox, Chip, LinearProgress, Link, Paper, Stack, TextField, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DescriptionOutlinedIcon from '@mui/icons-material/DescriptionOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import PhotoCameraOutlinedIcon from '@mui/icons-material/PhotoCameraOutlined';
import SearchIcon from '@mui/icons-material/Search';
import { usePlatformHost } from '@marinoscar/platform-web/core';
import { Link as RouterLink, useNavigate } from 'react-router-dom';

import { errorMessage } from '../properties/errors';
import type { Completion, CompletionDetail, ItemCompletion } from './completionApi';

const POLL_MS = 3000;
const action = { minHeight: 44 } as const;

interface Options {
  productId: string;
  assetId?: string;
  name: string;
  canWrite: boolean;
  /** Details were added to the item. */
  onAdded: () => void;
  /** Opens the file dialog of the item with these files. */
  onFiles: (files: File[]) => void;
}

function Row({ icon, title, text, onClick }: { icon: ReactNode; title: string; text: string; onClick: () => void }) {
  return (
    <ButtonBase onClick={onClick} sx={{ display: 'flex', gap: 2, width: '100%', textAlign: 'left', justifyContent: 'flex-start', py: 1.5, borderTop: 1, borderColor: 'divider' }}>
      <Box sx={{ width: 44, height: 44, borderRadius: 2, display: 'grid', placeItems: 'center', bgcolor: 'action.selected', color: 'primary.main', flex: 'none' }}>{icon}</Box>
      <Box>
        <Typography sx={{ fontWeight: 600 }}>{title}</Typography>
        <Typography variant="body2" color="text.secondary">
          {text}
        </Typography>
      </Box>
    </ButtonBase>
  );
}

function Review({ completion, name, busy, onSend, onSeparate, onClose, onInvoice }: {
  completion: Completion;
  name: string;
  busy: boolean;
  onSend: (body: { fields: string[]; keep: string[]; edits: Record<string, string> }) => void;
  onSeparate: () => void;
  onClose: () => void;
  onInvoice: () => void;
}) {
  const [unticked, setUnticked] = useState<ReadonlySet<string>>(new Set());
  const [editing, setEditing] = useState(false);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const adds = completion.details.filter((each) => !each.question);
  const chosen = adds.filter((each) => !unticked.has(each.keys[0]!));
  const toggle = (key: string) =>
    setUnticked((old) => {
      const next = new Set(old);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  const source = (each: CompletionDetail) => (
    <Link component={RouterLink} to={`/evidence/${each.evidenceId}`} variant="body2">
      {each.from}
    </Link>
  );

  if (completion.different) {
    return (
      <Stack spacing={1.5}>
        <Typography>This looks like {completion.different.shows}, not {name}. What should I do?</Typography>
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5 }}>
          <Button variant="contained" disabled={busy} sx={action} onClick={onSeparate}>
            Add it as a new item
          </Button>
          <Button variant="outlined" color="inherit" disabled={busy} sx={action} onClick={onClose}>
            Keep it with this one
          </Button>
        </Box>
      </Stack>
    );
  }
  const count = completion.details.length;
  return (
    <Stack spacing={1.5}>
      <Box>
        <Typography variant="h6" component="h3">
          {count === 0 ? 'Nothing new in these files' : `${count} ${count === 1 ? 'detail' : 'details'} to add`}
        </Typography>
        {count > 0 && <Typography color="text.secondary">Nothing is changed until you add it.</Typography>}
      </Box>
      {adds.map((each) => {
        const key = each.keys[0]!;
        return (
          <Box key={key} sx={{ display: 'flex', gap: 1, alignItems: 'flex-start', borderTop: 1, borderColor: 'divider', pt: 1.5 }}>
            <Checkbox checked={!unticked.has(key)} onChange={() => toggle(key)} slotProps={{ input: { 'aria-label': each.label } }} />
            <Box sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
              <Typography sx={{ fontWeight: 600 }}>{each.label}</Typography>
              {editing && each.keys.length === 1 ? (
                <TextField size="small" fullWidth label={`${each.label}, as it should be`} value={edits[key] ?? each.value} onChange={(e) => setEdits({ ...edits, [key]: e.target.value })} />
              ) : (
                <Typography color="text.secondary">{each.value}</Typography>
              )}
              {source(each)}
            </Box>
            <Chip size="small" label="Was empty" />
          </Box>
        );
      })}
      {completion.details
        .filter((each) => each.question)
        .map((each) => (
          <Paper key={each.keys[0]} sx={{ p: 2, borderRadius: 3, bgcolor: 'action.hover' }} component="section" aria-label={each.question!.title}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 1, alignItems: 'start' }}>
              <Typography sx={{ fontWeight: 600 }}>{each.question!.title}</Typography>
              <Chip size="small" color="warning" variant="outlined" label="Needs you" />
            </Box>
            <Typography color="text.secondary">{each.question!.text}</Typography>
            {source(each)}
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5, mt: 1 }}>
              <Button variant="outlined" color="inherit" disabled={busy} sx={action} onClick={() => onSend({ fields: each.keys, keep: [], edits: {} })}>
                {each.question!.take}
              </Button>
              <Button variant="outlined" color="inherit" disabled={busy} sx={action} onClick={() => onSend({ fields: [], keep: each.keys, edits: {} })}>
                {each.question!.keep}
              </Button>
            </Box>
          </Paper>
        ))}
      {completion.otherLines > 0 && (
        <Button color="inherit" variant="outlined" disabled={busy} sx={{ ...action, alignSelf: 'start' }} onClick={onInvoice}>
          Review the whole invoice
        </Button>
      )}
      <Box sx={{ display: 'flex', gap: 1.5 }}>
        {adds.length > 0 && (
          <Button variant="outlined" color="inherit" startIcon={<EditOutlinedIcon />} sx={action} onClick={() => setEditing(!editing)}>
            Edit
          </Button>
        )}
        {adds.length > 0 && (
          <Button
            variant="contained"
            disabled={busy || chosen.length === 0}
            sx={{ ...action, flex: 1 }}
            onClick={() => onSend({ fields: chosen.flatMap((each) => each.keys), keep: [], edits })}
          >
            Add {chosen.length} {chosen.length === 1 ? 'detail' : 'details'}
          </Button>
        )}
        <Button color="inherit" disabled={busy} sx={action} onClick={onClose}>
          {count === 0 ? 'OK' : 'Not now'}
        </Button>
      </Box>
    </Stack>
  );
}

/** `card` to place on the item, `read` to call with the files just saved with it. */
export function useCompletion({ productId, assetId, name, canWrite, onAdded, onFiles }: Options): { card: ReactNode; read: (evidenceIds: string[]) => void } {
  const { api, viewer } = usePlatformHost();
  const navigate = useNavigate();
  const canCapture = viewer.hasPermission('capture:use');
  const [state, setState] = useState<ItemCompletion | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const inputs = { camera: useRef<HTMLInputElement>(null), photos: useRef<HTMLInputElement>(null), document: useRef<HTMLInputElement>(null) };
  const path = `/products/${encodeURIComponent(productId)}/completion`;

  const load = useCallback(
    () =>
      api
        .get<ItemCompletion>(assetId ? `${path}?assetId=${assetId}` : path)
        .then((answer) => setState(answer?.missing ? answer : null))
        // The rest of the item does not depend on it.
        .catch(() => undefined),
    [api, path, assetId],
  );
  useEffect(() => {
    void load();
  }, [load]);
  const waiting = state?.completion?.status === 'waiting';
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(timer);
  }, [waiting, load]);

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setFailure(null);
    try {
      await work();
    } catch (error) {
      setFailure(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  const read = (evidenceIds: string[]) => {
    if (!canWrite || !canCapture) return;
    void run(async () => setState(await api.post<ItemCompletion>(path, { evidenceIds: evidenceIds.slice(0, 10), assetId })));
  };
  const chosen = (event: ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.target.files ?? [])];
    event.target.value = '';
    if (files.length) onFiles(files);
  };

  const completion = state?.completion ?? null;
  const send = (to: string, body: object) =>
    run(async () => {
      setState(await api.post<ItemCompletion>(`/completions/${completion!.id}/${to}`, body));
      onAdded();
    });
  const missing = state?.missing ?? [];
  const card =
    !state || (!canWrite && missing.length === 0) ? null : (
      <Paper variant="outlined" component="section" aria-label="Complete this item" sx={{ p: { xs: 2, sm: 3 }, borderRadius: 3 }}>
        <Stack spacing={2}>
          {failure && <Alert severity="error">{failure}</Alert>}
          {completion?.status === 'waiting' && (
            <Box>
              <Typography>Saved with {name}. Reading the files.</Typography>
              <LinearProgress aria-label="Reading the files" />
            </Box>
          )}
          {completion?.status === 'failed' && <Alert severity="info">The files are saved with {name}. They could not be read; edit the details by hand.</Alert>}
          {completion?.status === 'done' && canWrite && (
            <Review
              key={completion.id}
              completion={completion}
              name={name}
              busy={busy}
              onSend={(body) => void send('accept', body)}
              onClose={() => void send('close', {})}
              onSeparate={() =>
                void run(async () => {
                  const { captureId } = await api.post<{ captureId: string }>(`/completions/${completion.id}/separate`, {});
                  void navigate(`/capture/${captureId}`);
                })
              }
              onInvoice={() =>
                void run(async () => {
                  const capture = await api.post<{ id: string }>('/captures', { evidenceIds: completion.evidenceIds, purpose: 'invoice' });
                  void navigate(`/capture/${capture.id}`);
                })
              }
            />
          )}
          {missing.length > 0 && (
            <Box>
              <Typography variant="h6" component="h2">
                Still missing
              </Typography>
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, my: 1 }}>
                {missing.map((each) => (
                  <Chip key={each.key} color="warning" variant="outlined" label={each.label} />
                ))}
              </Box>
              <Typography variant="body2" color="text.secondary">
                A photo of the label or the receipt can fill these in.
              </Typography>
            </Box>
          )}
          {canWrite && (
            <Box>
              <Typography variant="h6" component="h2" sx={{ mb: 1 }}>
                Add to this item
              </Typography>
              <Row icon={<PhotoCameraOutlinedIcon />} title="Take a photo" text="The label, another side, or the receipt" onClick={() => inputs.camera.current?.click()} />
              <Row icon={<AddIcon />} title="Choose photos" text="Also screenshots, such as an order page" onClick={() => inputs.photos.current?.click()} />
              <Row icon={<DescriptionOutlinedIcon />} title="Choose a document" text="Invoice, manual or warranty, as PDF" onClick={() => inputs.document.current?.click()} />
              {canCapture && viewer.isFeatureEnabled('ai') && (
                <Row
                  icon={<SearchIcon />}
                  title="Look it up on the web"
                  text="Uses the brand and model"
                  onClick={() => void run(async () => {
                    await api.post(`/products/${encodeURIComponent(productId)}/lookup`, {});
                    onAdded();
                  })}
                />
              )}
              <input ref={inputs.camera} type="file" hidden accept="image/*" capture="environment" onChange={chosen} data-testid="completion-camera" />
              <input ref={inputs.photos} type="file" hidden accept="image/*" multiple onChange={chosen} data-testid="completion-photos" />
              <input ref={inputs.document} type="file" hidden accept="application/pdf" multiple onChange={chosen} data-testid="completion-document" />
            </Box>
          )}
        </Stack>
      </Paper>
    );
  return { card, read };
}
