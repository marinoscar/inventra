// "Photos and documents" on a product, thing or place screen
// (docs/images/mock/item-story.png), with its Add dialog.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Alert,
  Box,
  Button,
  ButtonBase,
  CircularProgress,
  Dialog,
  Divider,
  MenuItem,
  Paper,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
  useMediaQuery,
} from '@mui/material';
import { useTheme } from '@mui/material/styles';
import AddIcon from '@mui/icons-material/Add';
import DescriptionOutlinedIcon from '@mui/icons-material/DescriptionOutlined';
import { isPlatformApiError, usePlatformHost } from '@marinoscar/platform-web/core';

import { addedLabel, altText, isDocument, kindLabel, type Evidence, type EvidenceKind } from '../../pictures/api';
import { Picture } from '../../pictures/Picture';
import { PhotoUploader } from '../../uploads/PhotoUploader';
import { addLink, listFiles, listStored, type Target } from './evidenceApi';

const said = (e: unknown) => (isPlatformApiError(e) ? e.message : 'Could not reach the server. Try again.');
const TILE = 110;

const dateOf = (file: Evidence) => addedLabel(file.takenOn ? `${file.takenOn}T12:00:00` : file.createdAt);

/** One file as a small picture (or an icon), pressed to open it. */
export function FileTile({ file, label, onClick }: { file: Evidence; label: string; onClick: () => void }) {
  const doc = isDocument(file);
  return (
    <Box sx={{ width: TILE, minWidth: 0 }}>
      <Box sx={{ position: 'relative' }}>
        <Picture
          picture={file.picture}
          alt={altText(file)}
          use="list"
          document={doc}
          icon={doc ? <DescriptionOutlinedIcon aria-hidden /> : undefined}
          caption={file.picture ? undefined : kindLabel(file)}
          retry={false}
          sizes={`${TILE}px`}
          sx={{ width: TILE }}
        />
        <ButtonBase
          aria-label={label}
          focusRipple
          onClick={onClick}
          sx={{ position: 'absolute', inset: 0, zIndex: 3, borderRadius: '12px', '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main' } }}
        />
      </Box>
      <Typography variant="caption" color="text.secondary" component="p" sx={{ textAlign: 'center' }}>
        {kindLabel(file)}, {dateOf(file)}
      </Typography>
    </Box>
  );
}

const grid = { display: 'flex', flexWrap: 'wrap', gap: 2, listStyle: 'none', m: 0, p: 0 } as const;

const DOCUMENT_KINDS: Array<[EvidenceKind, string]> = [
  ['invoice', 'Invoice'],
  ['manual', 'Manual'],
  ['warranty', 'Warranty'],
  ['other', 'Other file'],
];

/** What is already stored and not yet on this record. */
function Stored({ subject, onAdded }: { subject: Target; onAdded: () => void }) {
  const { api } = usePlatformHost();
  const [files, setFiles] = useState<Evidence[] | null>(null);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [added, setAdded] = useState<string[]>([]);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    let gone = false;
    listStored(api, page)
      .then((result) => {
        if (gone) return;
        setPages(result.totalPages);
        setFiles((before) => [...(before ?? []), ...result.items.filter((file) => !before?.some((each) => each.id === file.id))]);
      })
      .catch((e) => !gone && setFailure(said(e)));
    return () => {
      gone = true;
    };
  }, [api, page]);

  const pick = async (file: Evidence) => {
    setFailure(null);
    try {
      await addLink(api, file.id, subject);
      setAdded((ids) => [...ids, file.id]);
      onAdded();
    } catch (e) {
      setFailure(said(e));
    }
  };

  const free = files?.filter((file) => !added.includes(file.id) && !file.links.some((link) => link[subject.key] === subject.id));
  return (
    <Stack spacing={2}>
      {failure && <Alert severity="error">{failure}</Alert>}
      {added.length > 0 && <Alert severity="success">Added {added.length}.</Alert>}
      {!free && !failure && <CircularProgress aria-label="Loading" />}
      {free?.length === 0 && <Typography color="text.secondary">Nothing else is stored.</Typography>}
      <Box component="ul" sx={grid}>
        {free?.map((file) => (
          <li key={file.id}>
            <FileTile file={file} label={`Add ${altText(file)}`} onClick={() => void pick(file)} />
          </li>
        ))}
      </Box>
      {page < pages && (
        <Button color="inherit" variant="outlined" onClick={() => setPage(page + 1)} sx={{ minHeight: 44, alignSelf: 'start' }}>
          Show more
        </Button>
      )}
    </Stack>
  );
}

function AddDialog({
  subject,
  files,
  onChanged,
  onClose: close,
  onFiles,
}: {
  subject: Target;
  /** Chosen before the dialog opened. */
  files: File[];
  onChanged: () => void;
  onClose: () => void;
  onFiles?: (evidenceIds: string[]) => void;
}) {
  const waiting = useRef(files);
  const saved = useRef(new Set<string>());
  const takeFiles = useCallback(() => waiting.current.splice(0), []);
  // However the dialog is left, what was saved is read.
  const onClose = () => {
    if (saved.current.size) onFiles?.([...saved.current]);
    close();
  };
  const theme = useTheme();
  const phone = useMediaQuery(theme.breakpoints.down('sm'));
  const [mode, setMode] = useState<'new' | 'stored'>('new');
  const [documentKind, setDocumentKind] = useState<EvidenceKind>('invoice');
  return (
    // No close on Escape or a click outside: that would stop uploads without asking.
    <Dialog open fullScreen={phone} fullWidth maxWidth="sm" slotProps={{ paper: { 'aria-label': 'Add photo or document' } }}>
      <Stack spacing={2} sx={{ p: 2 }}>
        <ToggleButtonGroup exclusive size="small" value={mode} onChange={(_, next) => next && setMode(next)} aria-label="Where from">
          <ToggleButton value="new" sx={{ minHeight: 44, px: 2 }}>
            New files
          </ToggleButton>
          <ToggleButton value="stored" sx={{ minHeight: 44, px: 2 }}>
            Already stored
          </ToggleButton>
        </ToggleButtonGroup>
        {mode === 'new' ? (
          <>
            <TextField select label="A PDF is a" value={documentKind} onChange={(e) => setDocumentKind(e.target.value as EvidenceKind)}>
              {DOCUMENT_KINDS.map(([kind, label]) => (
                <MenuItem key={kind} value={kind}>
                  {label}
                </MenuItem>
              ))}
            </TextField>
            <PhotoUploader
              title="Add photo or document"
              allowDocuments
              documentKind={documentKind}
              linkTo={{ [subject.key]: subject.id } as { productId: string }}
              takeFiles={takeFiles}
              onSaved={(evidence) => {
                saved.current.add(evidence.id);
                onChanged();
              }}
              onCancel={onClose}
              primaryAction={{ label: 'Done', onClick: onClose }}
            />
          </>
        ) : (
          <>
            <Stored subject={subject} onAdded={onChanged} />
            <Button variant="contained" onClick={onClose} sx={{ minHeight: 48 }}>
              Done
            </Button>
          </>
        )}
      </Stack>
    </Dialog>
  );
}

export interface EvidenceCardOptions {
  /** The record new files are linked to. */
  subject: Target;
  /** Further records whose files are shown too: a product's lots, a thing's product. */
  also?: Target[];
  canWrite: boolean;
  /** A file was added: the record may have a new main picture. */
  onChanged: () => void | Promise<unknown>;
  /** A press on a tile. */
  onOpen: (file: Evidence) => void;
  /** New files were saved with the record and the dialog was left. */
  onFiles?: (evidenceIds: string[]) => void;
}

/**
 * The files of a record: `files` for the source badges, `card` to place, `add`
 * to open the Add dialog from elsewhere, and `element` to render once.
 */
export function useEvidenceCard({ subject, also = [], canWrite, onChanged, onOpen, onFiles }: EvidenceCardOptions): {
  files: Evidence[];
  card: ReactNode;
  add: (files?: File[]) => void;
  element: ReactNode;
} {
  const { api } = usePlatformHost();
  const [state, setState] = useState<{ files?: Evidence[]; error?: string; off?: boolean }>({});
  const [adding, setAdding] = useState<File[] | null>(null);
  const targets = JSON.stringify([subject, ...also].map(({ key, id }) => [key, id]));

  const reload = useCallback(async () => {
    try {
      const lists = await Promise.all((JSON.parse(targets) as Array<[Target['key'], string]>).map(([key, id]) => listFiles(api, { key, id })));
      const all = new Map(lists.flatMap((list) => list.items).map((file) => [file.id, file]));
      setState({ files: [...all.values()] });
    } catch (e) {
      // No such route: this installation stores no files, so there is no card.
      if (isPlatformApiError(e) && e.status === 404) setState({ off: true });
      else setState((before) => ({ ...before, error: said(e) }));
    }
  }, [api, targets]);
  useEffect(() => {
    void reload();
  }, [reload]);

  const changed = () => {
    void reload();
    void onChanged();
  };
  const files = state.files ?? [];
  // A button's click event is not a list of files.
  const add = (chosen?: File[]) => setAdding(Array.isArray(chosen) ? chosen : []);

  const card = state.off ? null : (
    <Paper variant="outlined" component="section" aria-label="Photos and documents" sx={{ p: { xs: 2, sm: 3 }, borderRadius: 3 }}>
      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'baseline', mb: 1.5 }}>
        <Typography variant="h6" component="h2">
          Photos and documents
        </Typography>
        {state.files && (
          <Typography variant="body2" color="text.secondary">
            {files.length}
          </Typography>
        )}
      </Stack>
      <Divider sx={{ mb: 2 }} />
      {state.error && (
        <Alert
          severity="error"
          sx={{ mb: 2 }}
          action={
            <Button color="inherit" onClick={() => void reload()} sx={{ minHeight: 44 }}>
              Retry
            </Button>
          }
        >
          The photos and documents did not load. {state.error}
        </Alert>
      )}
      {!state.files && !state.error && <CircularProgress aria-label="Loading" />}
      {state.files && files.length === 0 && (
        <Typography color="text.secondary" sx={{ mb: canWrite ? 2 : 0 }}>
          {canWrite ? 'Add a photo, receipt or manual.' : 'No photos or documents.'}
        </Typography>
      )}
      {state.files && (
        <Box component="ul" sx={grid}>
          {files.map((file) => (
            <li key={file.id}>
              <FileTile file={file} label={`Open ${altText(file)}`} onClick={() => onOpen(file)} />
            </li>
          ))}
          {canWrite && (
            <li>
              <ButtonBase
                aria-label="Add a photo or document"
                focusRipple
                onClick={() => add()}
                sx={{ width: TILE, height: TILE, borderRadius: '12px', border: '1px dashed', borderColor: 'text.disabled' }}
              >
                <AddIcon />
              </ButtonBase>
            </li>
          )}
        </Box>
      )}
    </Paper>
  );

  const element = adding ? <AddDialog subject={subject} files={adding} onChanged={changed} onClose={() => setAdding(null)} onFiles={onFiles} /> : null;
  return { files, card, add, element };
}
