// `/evidence/:id` (docs/images/mock/evidence.png): the file, what it supports,
// how the selected detail is known, and removing a link or the file.
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  Alert,
  Box,
  Button,
  ButtonBase,
  Chip,
  CircularProgress,
  Container,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  Link,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import CheckIcon from '@mui/icons-material/Check';
import DescriptionOutlinedIcon from '@mui/icons-material/DescriptionOutlined';
import { isPlatformApiError, usePlatformHost } from '@marinoscar/platform-web/core';
import { Link as RouterLink, useNavigate, useParams, useSearchParams } from 'react-router-dom';

import { addedLabel, getEvidence, kindLabel, type Evidence, type EvidenceLink } from '../../pictures/api';
import { Picture } from '../../pictures/Picture';
import { ConfirmDialog } from '../properties/ConfirmDialog';
import { listInventory, type InventoryRow } from './api';
import { Card } from './Card';
import { addLink, deleteFile, fileUrl, removeLink, targetOf, type Target } from './evidenceApi';
import { EvidenceFile, type Mark } from './EvidenceFile';
import { timeLabel } from './itemApi';
import { SOURCE_WORDS } from './SourceBadge';
import { detailText, readTarget, type TargetRecord } from './targets';

const said = (e: unknown) => (isPlatformApiError(e) ? e.message : 'Could not reach the server. Try again.');
const action = { minHeight: 44 } as const;
/** How often, and how many times, a file with nothing to show yet is asked for again. */
const PREVIEW_POLL_MS = 2000;
const PREVIEW_POLLS = 60;
const idOf = (target: Target) => `${target.key}:${target.id}`;

interface Lost {
  field: string;
  productId?: string;
  assetId?: string;
  lotId?: string;
  placeId?: string;
  movementId?: string;
}

/** Asks first. A file that still supports something is refused by the API, which says what. */
function DeleteDialog({ file, records, onDeleted, onClose }: { file: Evidence; records: Map<string, TargetRecord>; onDeleted: () => void; onClose: () => void }) {
  const { api } = usePlatformHost();
  const [inUse, setInUse] = useState<Lost[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const remove = async () => {
    setBusy(true);
    setError(null);
    try {
      await deleteFile(api, file.id, inUse !== null);
      onDeleted();
    } catch (e) {
      if (isPlatformApiError(e) && e.code === 'EVIDENCE_IN_USE') setInUse((e.details as { facts?: Lost[] } | undefined)?.facts ?? []);
      else setError(said(e));
      setBusy(false);
    }
  };

  const name = (lost: Lost) => {
    const target = targetOf(lost);
    const record = target ? records.get(idOf(target)) : undefined;
    return `${record?.name ?? 'Another record'}: ${detailText(record, lost.field)}`;
  };

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>Delete this file?</DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          {error && <Alert severity="error">{error}</Alert>}
          {inUse === null ? (
            <Typography>The file is removed for the whole household. This cannot be undone.</Typography>
          ) : (
            <>
              <Typography>
                {inUse.length === 0 ? 'Something still uses this file. It is removed from there too.' : 'These details lose their source:'}
              </Typography>
              {inUse.length > 0 && (
                <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
                  {inUse.map((lost, index) => (
                    <li key={index}>{name(lost)}</li>
                  ))}
                </Box>
              )}
            </>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} sx={action}>
          Cancel
        </Button>
        <Button variant="contained" color="error" disabled={busy} onClick={() => void remove()} sx={action}>
          {inUse === null ? 'Delete file' : 'Delete anyway'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/** "Link to another item": search the inventory and press one. */
function LinkDialog({ file, onLinked, onClose }: { file: Evidence; onLinked: () => void; onClose: () => void }) {
  const { api } = usePlatformHost();
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<InventoryRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let gone = false;
    const timer = setTimeout(() => {
      listInventory(api, new URLSearchParams({ ...(q.trim() && { q: q.trim() }), pageSize: '20' }))
        .then((page) => !gone && setRows(page.items))
        .catch((e) => !gone && setError(said(e)));
    }, 200);
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [api, q]);

  const pick = async (row: InventoryRow) => {
    setError(null);
    try {
      await addLink(api, file.id, row.assetId ? { key: 'assetId', id: row.assetId } : { key: 'productId', id: row.productId });
      onLinked();
    } catch (e) {
      setError(said(e));
    }
  };

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>Link to another item</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <TextField label="Search your items" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
          {error && <Alert severity="error">{error}</Alert>}
          {!rows && !error && <CircularProgress aria-label="Loading" />}
          {rows?.length === 0 && <Typography color="text.secondary">Nothing found.</Typography>}
          <Stack>
            {rows?.map((row) => (
              <Button key={`${row.productId}:${row.assetId}`} color="inherit" onClick={() => void pick(row)} sx={{ ...action, justifyContent: 'flex-start', textAlign: 'left' }}>
                {row.name}
              </Button>
            ))}
          </Stack>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} sx={action}>
          Cancel
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function FactRow({ icon, title, text }: { icon: ReactNode; title: string; text: string }) {
  return (
    <Stack direction="row" spacing={2} sx={{ alignItems: 'center', py: 1.5, borderBottom: 1, borderColor: 'divider' }}>
      <Box aria-hidden sx={{ width: 44, height: 44, borderRadius: 2, bgcolor: 'action.selected', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
        {icon}
      </Box>
      <Box sx={{ minWidth: 0 }}>
        <Typography sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{title}</Typography>
        <Typography variant="body2" color="text.secondary">
          {text}
        </Typography>
      </Box>
    </Stack>
  );
}

const noun = (file: Evidence) => (file.kind === 'other' ? 'file' : file.kind === 'invoice' ? 'invoice' : file.kind);

/** How the detail the selected link proves is known. */
function ThisFact({ file, link, record }: { file: Evidence; link: EvidenceLink; record: TargetRecord | undefined }) {
  const field = link.field!;
  const fact = record?.facts.find((each) => each.field === field);
  const from =
    fact?.source === 'read' ? `Read from this ${noun(file)}${link.page ? `, page ${link.page}` : ''}` : fact ? SOURCE_WORDS[fact.source] : 'No source is recorded for this detail.';
  const person = [fact?.recordedBy && `By ${fact.recordedBy.name ?? 'a household member'}`, fact?.recordedAt && timeLabel(fact.recordedAt)]
    .filter(Boolean)
    .join(', ');
  const verb = fact?.source === 'inferred' ? 'Not confirmed yet' : fact?.source === 'stated' ? 'Recorded' : 'Confirmed';
  return (
    <Card title="This fact">
      <FactRow icon={<DescriptionOutlinedIcon color="primary" />} title={detailText(record, field)} text={from} />
      {fact && person && <FactRow icon={<CheckIcon />} title={verb} text={person} />}
    </Card>
  );
}

function Screen({ file, reload }: { file: Evidence; reload: () => Promise<void> }) {
  const { api, viewer } = usePlatformHost();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [records, setRecords] = useState<Map<string, TargetRecord>>(new Map());
  const [dialog, setDialog] = useState<'link' | 'delete' | { unlink: EvidenceLink } | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const canWrite = viewer.hasPermission('inventory:write');
  const title = file.title ?? kindLabel(file);

  const targets = useMemo(() => {
    const all = file.links.flatMap((link) => targetOf(link) ?? []);
    return [...new Map(all.map((target) => [idOf(target), target])).values()];
  }, [file]);
  useEffect(() => {
    let gone = false;
    void Promise.all(targets.map((target) => readTarget(api, target))).then(
      (found) => !gone && setRecords(new Map(found.map((record) => [idOf(record), record]))),
    );
    return () => {
      gone = true;
    };
  }, [api, targets]);

  const recordOf = (link: EvidenceLink) => {
    const target = targetOf(link);
    return target ? records.get(idOf(target)) : undefined;
  };
  const selected =
    file.links.find((link) => link.id === params.get('link')) ?? file.links.find((link) => link.region) ?? file.links.find((link) => link.field) ?? file.links[0];
  const mark: Mark | null = selected?.region
    ? { region: selected.region, label: `Marked: ${selected.field ? detailText(recordOf(selected), selected.field) : 'the part this is about'}` }
    : null;
  const facts = file.links.filter((link) => link.field).length;

  const download = async () => {
    setFailure(null);
    try {
      // A new link each time: they last minutes.
      const { url } = await fileUrl(api, file.id);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = title;
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
      anchor.click();
    } catch (e) {
      setFailure(`The file could not be downloaded. ${said(e)}`);
    }
  };

  const deleted = () => {
    const home = [...records.values()].find((record) => record.href)?.href;
    void navigate(home ?? '/inventory', { replace: true });
  };

  return (
    <>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ justifyContent: 'space-between', alignItems: { sm: 'flex-start' }, mb: 3 }}>
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="h4" component="h1" sx={{ overflowWrap: 'anywhere' }}>
            {title}
          </Typography>
          <Typography color="text.secondary">
            Added {addedLabel(file.createdAt)}.{' '}
            {targets.length === 0 ? 'Supports nothing yet.' : `Supports ${targets.length} ${targets.length === 1 ? 'item' : 'items'}.`}
          </Typography>
        </Box>
        <Stack direction="row" useFlexGap spacing={1.5} sx={{ flexWrap: 'wrap' }}>
          <Button variant="outlined" color="inherit" onClick={() => void download()} sx={action}>
            Download
          </Button>
          {canWrite && (
            <Button variant="outlined" color="inherit" startIcon={<AddIcon />} onClick={() => setDialog('link')} sx={action}>
              Link to another item
            </Button>
          )}
        </Stack>
      </Stack>
      {failure && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {failure}
        </Alert>
      )}
      <Box sx={{ display: 'grid', gap: 3, alignItems: 'start', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 2fr) minmax(0, 1fr)' } }}>
        <Paper variant="outlined" sx={{ p: { xs: 1.5, sm: 2 }, borderRadius: 3, minWidth: 0 }}>
          <EvidenceFile file={file} page={selected?.page ?? null} mark={mark} />
        </Paper>
        <Stack spacing={3}>
          <Card title="Supports">
            {file.links.length === 0 && (
              <Typography color="text.secondary" sx={{ pt: 2 }}>
                Nothing yet.
              </Typography>
            )}
            <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
              {file.links.map((link) => {
                const record = recordOf(link);
                const name = record?.name ?? 'Loading';
                const line = [link.field ? detailText(record, link.field) : 'This file belongs to it', link.page && `page ${link.page}`].filter(Boolean).join(', ');
                const shown = link.id === selected?.id;
                return (
                  <Box component="li" key={link.id} sx={{ py: 1.5, borderBottom: 1, borderColor: 'divider' }}>
                    <ButtonBase
                      focusRipple
                      aria-pressed={shown}
                      aria-label={`Show ${name}: ${line}`}
                      onClick={() => setParams({ link: link.id }, { replace: true })}
                      sx={{ width: '100%', minHeight: 56, textAlign: 'left', gap: 2, borderRadius: 2, '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main' } }}
                    >
                      <Picture picture={record?.picture} alt={name} use="list" categoryId={record?.categoryId} retry={false} sx={{ width: 56 }} />
                      <Box sx={{ flex: 1, minWidth: 0 }}>
                        <Typography sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{name}</Typography>
                        <Typography variant="body2" color="text.secondary">
                          {line}
                        </Typography>
                      </Box>
                      {shown && <Chip component="span" size="small" color="primary" variant="outlined" label="Shown" />}
                    </ButtonBase>
                    <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
                      {record?.href && (
                        <Link component={RouterLink} to={record.href} aria-label={`Open ${name}`} sx={{ display: 'inline-flex', alignItems: 'center', minHeight: 44 }}>
                          Open
                        </Link>
                      )}
                      {canWrite && (
                        <Button color="inherit" aria-label={`Remove link to ${name}`} onClick={() => setDialog({ unlink: link })} sx={action}>
                          Remove link
                        </Button>
                      )}
                    </Stack>
                  </Box>
                );
              })}
            </Box>
          </Card>
          {selected?.field && <ThisFact file={file} link={selected} record={recordOf(selected)} />}
          {canWrite && (
            <Card title="Remove">
              <Typography variant="body2" color="text.secondary" sx={{ py: 2 }}>
                {facts === 0
                  ? 'No details come from this file. You are asked before it is deleted.'
                  : `${facts} ${facts === 1 ? 'fact' : 'facts'} would lose their source. You will see them before anything is deleted.`}
              </Typography>
              <Divider sx={{ mb: 1.5 }} />
              <Button variant="outlined" color="error" onClick={() => setDialog('delete')} sx={action}>
                Delete file
              </Button>
            </Card>
          )}
        </Stack>
      </Box>
      {dialog === 'link' && (
        <LinkDialog
          file={file}
          onClose={() => setDialog(null)}
          onLinked={() => {
            setDialog(null);
            void reload();
          }}
        />
      )}
      {dialog === 'delete' && <DeleteDialog file={file} records={records} onDeleted={deleted} onClose={() => setDialog(null)} />}
      {dialog !== null && typeof dialog === 'object' && (
        <ConfirmDialog
          title="Remove this link?"
          text={`The file stays. ${recordOf(dialog.unlink)?.name ?? 'The record'} no longer shows it.`}
          confirmLabel="Remove link"
          onConfirm={async () => {
            await removeLink(api, dialog.unlink.id);
            setDialog(null);
            await reload();
          }}
          onClose={() => setDialog(null)}
        />
      )}
    </>
  );
}

export function EvidencePage() {
  const { id = '' } = useParams();
  const { api } = usePlatformHost();
  const [state, setState] = useState<{ file?: Evidence; missing?: boolean; error?: string }>({});
  const reload = useCallback(async () => {
    try {
      setState({ file: await getEvidence(api, id) });
    } catch (e) {
      const status = isPlatformApiError(e) ? e.status : 0;
      setState(status === 404 || status === 400 ? { missing: true } : { error: said(e) });
    }
  }, [api, id]);
  useEffect(() => {
    setState({});
    void reload();
  }, [reload]);

  // A HEIC has no picture until the API made one: the page asks again until it has.
  const waiting = state.file?.previewState === 'pending' && !state.file.picture;
  useEffect(() => {
    if (!waiting) return;
    let gone = false;
    let polls = 0;
    const timer = setInterval(() => {
      if ((polls += 1) >= PREVIEW_POLLS) clearInterval(timer);
      getEvidence(api, id).then(
        (file) => !gone && (file.previewState !== 'pending' || file.picture) && setState({ file }),
        // The next try, or a reload of the page, asks again.
        () => undefined,
      );
    }, PREVIEW_POLL_MS);
    return () => {
      gone = true;
      clearInterval(timer);
    };
  }, [api, id, waiting]);

  return (
    <Container maxWidth="lg" sx={{ py: 3 }}>
      {state.file ? (
        <Screen file={state.file} reload={reload} />
      ) : state.missing ? (
        <Alert severity="warning">
          This file is not here. It may have been deleted.{' '}
          <Link component={RouterLink} to="/inventory">
            Back to Inventory
          </Link>
        </Alert>
      ) : state.error ? (
        <Alert
          severity="error"
          action={
            <Button color="inherit" onClick={() => void reload()} sx={action}>
              Retry
            </Button>
          }
        >
          {state.error}
        </Alert>
      ) : (
        <Box sx={{ display: 'grid', placeItems: 'center', py: 8 }}>
          <CircularProgress aria-label="Loading" />
        </Box>
      )}
    </Container>
  );
}
