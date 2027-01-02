import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Alert, Box, Button, Chip, Divider, IconButton, InputAdornment, LinearProgress, Paper, Stack, TextField, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import CloseIcon from '@mui/icons-material/Close';
import PlaceOutlinedIcon from '@mui/icons-material/PlaceOutlined';
import { isPlatformApiError, usePlatformHost } from '@marinoscar/platform-web/core';
import { createStorageObjectsClient } from '@marinoscar/platform-web/storage/headless';
import { Link as RouterLink, useNavigate } from 'react-router-dom';

import { Picture } from '../../pictures/Picture';
import { preparePhoto } from '../../uploads/preparePhoto';
import { uploadObject, type PutPart } from '../../uploads/uploadObject';
import { createCapture } from '../capture/api';
import { errorMessage } from '../properties/errors';
import { amount, resultHref as href, softYellow, where } from './ResultRow';
import { fieldSx } from './SearchField';
import { aiNotice, notThisOne, searchByPhoto, type PhotoMatch, type PhotoResult } from './searchApi';

const ACTION = { minHeight: 44 } as const;
const STEPS = ['Reading your photo', 'Searching your things', 'Looking again at the closest ones'];
/** About how long each step takes: the API answers once, at the end. */
const STEP_MS = 2_500;

const key = (match: PhotoMatch) => `${match.productId}:${match.assetId ?? ''}`;

interface Uploaded {
  objectId: string;
  preview: string | null;
}

interface PhotoFindProps {
  file: File;
  onClose: () => void;
  putPart?: PutPart;
}

const fileKeys = new WeakMap<File, number>();
let files = 0;
function fileKey(file: File) {
  if (!fileKeys.has(file)) fileKeys.set(file, (files += 1));
  return fileKeys.get(file);
}

/** Find by picture: the photo is uploaded, searched, and dropped unless the item is added from it. */
export function PhotoFind(props: PhotoFindProps) {
  // Nothing of one photo's search (result, rejections, words) is shown for another.
  return <PhotoSearch key={fileKey(props.file)} {...props} />;
}

function PhotoSearch({ file, onClose, putPart }: PhotoFindProps) {
  const { api, viewer } = usePlatformHost();
  const navigate = useNavigate();
  const [uploaded, setUploaded] = useState<Uploaded | null>(null);
  const [text, setText] = useState('');
  const [words, setWords] = useState('');
  const [result, setResult] = useState<PhotoResult | null>(null);
  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [rejected, setRejected] = useState<ReadonlySet<string>>(new Set());
  const [attempt, setAttempt] = useState(0);
  /** The upload a search was asked for: the API removes that one later by itself. */
  const searched = useRef<string | null>(null);

  useEffect(() => {
    const abort = new AbortController();
    const preview = typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : null;
    setUploaded(null);
    setError(null);
    const storage = createStorageObjectsClient(api);
    let object: string | null = null;
    // A photo left before it was searched has no one to remove it.
    const discard = () => {
      if (object && searched.current !== object) void storage.remove(object).catch(() => undefined);
    };
    preparePhoto(file)
      .then((prepared) => uploadObject(storage, prepared, { signal: abort.signal, onProgress: () => undefined, putPart }))
      .then((uploaded) => {
        object = uploaded.id;
        // Closed while it was being completed.
        if (abort.signal.aborted) discard();
        return storage.waitForReady(uploaded, { timeoutMs: 60_000 });
      })
      .then((object) => !abort.signal.aborted && setUploaded({ objectId: object.id, preview }))
      .catch((e: unknown) => !abort.signal.aborted && setError(errorMessage(e)));
    return () => {
      abort.abort();
      discard();
      if (preview) URL.revokeObjectURL(preview);
    };
  }, [api, file, putPart, attempt]);

  useEffect(() => {
    if (!uploaded) return;
    let current = true;
    setResult(null);
    setError(null);
    setStep(0);
    const timer = setInterval(() => setStep((at) => Math.min(at + 1, STEPS.length - 1)), STEP_MS);
    searched.current = uploaded.objectId;
    searchByPhoto(api, uploaded.objectId, words)
      .then((found) => current && setResult(found))
      .catch((e: unknown) => current && setError(isPlatformApiError(e) && e.status === 404 ? 'The photo is gone. Choose it again.' : errorMessage(e)))
      .finally(() => clearInterval(timer));
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [api, uploaded, words]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setWords(text.trim());
  };

  const reject = (match: PhotoMatch) => {
    setRejected((current) => new Set(current).add(key(match)));
    void notThisOne(api, match).catch(() => undefined);
  };

  /** Keeps the photo and starts a capture from it. */
  const add = async () => {
    try {
      const evidence = await api.post<{ id: string }>('/evidence', { storageObjectId: uploaded!.objectId, kind: 'photo' });
      const capture = await createCapture(api, { evidenceIds: [evidence.id], purpose: 'items', subject: 'one' });
      navigate(`/capture/${capture.id}`);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const kept = (matches: PhotoMatch[]) => matches.filter((match) => !rejected.has(key(match)));
  const same = kept(result?.same ?? []);
  const similar = kept(result?.similar ?? []);

  return (
    <Stack spacing={3}>
      <Box component="form" role="search" onSubmit={submit}>
        <TextField
          placeholder='Add words, such as "the small one"'
          value={text}
          onChange={(event) => setText(event.target.value)}
          fullWidth
          // A textarea, so that the mock's longer placeholder wraps at 360 px instead of being cut.
          multiline
          maxRows={3}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            setWords(text.trim());
          }}
          sx={fieldSx}
          slotProps={{
            htmlInput: { maxLength: 300, 'aria-label': 'Add words, such as "the small one"', enterKeyHint: 'search' },
            input: {
              startAdornment: uploaded?.preview && (
                <InputAdornment position="start">
                  <Box component="img" src={uploaded.preview} alt="Your photo" sx={{ width: 48, height: 48, objectFit: 'cover', borderRadius: 3 }} />
                </InputAdornment>
              ),
              endAdornment: (
                <InputAdornment position="end">
                  <IconButton aria-label="Close picture search" onClick={onClose} sx={{ width: 44, height: 44 }}>
                    <CloseIcon />
                  </IconButton>
                </InputAdornment>
              ),
            },
          }}
        />
      </Box>
      {error && (
        <Alert severity="error" action={<Button color="inherit" onClick={() => setAttempt((n) => n + 1)} sx={ACTION}>Retry</Button>}>
          The search did not run. {error}
        </Alert>
      )}
      {!error && !result && (
        <Box role="status">
          <LinearProgress aria-label="Searching by picture" sx={{ mb: 1 }} />
          {STEPS.map((label, at) => (
            <Typography key={label} color={uploaded && at <= step ? 'text.primary' : 'text.secondary'} sx={{ fontWeight: uploaded && at === step ? 700 : 400 }}>
              {label}
            </Typography>
          ))}
        </Box>
      )}
      {result && (
        <>
          {aiNotice(result.meaning) && <Alert severity="info">{aiNotice(result.meaning)}</Alert>}
          {same.map((match) => (
            <Box key={key(match)} component="section" aria-label="Same one">
              <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1.5 }}>
                <Typography variant="h6" component="h2">
                  Looks like your photo
                </Typography>
                <Chip label="Same one" sx={softYellow} />
              </Box>
              <Paper sx={{ p: 2, borderRadius: 4, bgcolor: 'action.hover', backgroundImage: 'none' }} elevation={0}>
                <Box sx={{ display: 'flex', gap: 2, alignItems: 'center' }}>
                  <Picture picture={match.picture} alt={match.name} use="list" categoryId={match.category} sx={{ width: { xs: 96, sm: 112 } }} />
                  <Box sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
                    <Typography variant="h6" component="p">
                      {match.name}
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      {match.why}
                    </Typography>
                  </Box>
                </Box>
                <Divider sx={{ my: 2 }} />
                <Box sx={{ display: 'flex', gap: 2, alignItems: 'center' }}>
                  <Box sx={{ ...softYellow, display: 'grid', p: 1.25, borderRadius: 2 }}>
                    <PlaceOutlinedIcon />
                  </Box>
                  <Box sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
                    <Typography sx={{ fontWeight: 700 }}>{match.places[0]?.path.slice(1).join(', ') || where(match)}</Typography>
                    <Typography variant="body2" color="text.secondary">
                      {[match.places[0]?.path[0], match.places.length > 1 && `and ${match.places.length - 1} more`].filter(Boolean).join(', ')}
                    </Typography>
                  </Box>
                  <Typography variant="h6" component="span">
                    {amount(match)}
                  </Typography>
                </Box>
                <Stack direction="row" useFlexGap spacing={1} sx={{ mt: 2, flexWrap: 'wrap' }}>
                  <Button component={RouterLink} to={href(match)} variant="contained" sx={ACTION}>
                    Open
                  </Button>
                  <Button variant="outlined" color="inherit" onClick={() => reject(match)} sx={ACTION}>
                    Not this one
                  </Button>
                </Stack>
              </Paper>
            </Box>
          ))}
          {similar.length > 0 && (
            <Box component="section" aria-label="Similar things">
              <Typography variant="h6" component="h2">
                Similar things
              </Typography>
              {similar.map((match) => (
                <Box key={key(match)} sx={{ display: 'flex', gap: 2, alignItems: 'center', py: 1.5, borderBottom: 1, borderColor: 'divider' }}>
                  <Picture picture={match.picture} alt={match.name} use="list" categoryId={match.category} />
                  <Box component={RouterLink} to={href(match)} sx={{ flex: 1, minWidth: 0, minHeight: 44, color: 'text.primary', textDecoration: 'none' }}>
                    <Typography sx={{ fontWeight: 700 }}>{match.name}</Typography>
                    <Typography variant="body2" color="text.secondary">
                      {[where(match), match.why].filter(Boolean).join('. ')}
                    </Typography>
                  </Box>
                  <Typography>{amount(match)}</Typography>
                  <IconButton aria-label={`Not this one: ${match.name}`} onClick={() => reject(match)} sx={{ width: 44, height: 44 }}>
                    <CloseIcon />
                  </IconButton>
                </Box>
              ))}
            </Box>
          )}
          {same.length === 0 && similar.length === 0 && result.meaning === 'used' && <Alert severity="info">Nothing here looks like it.</Alert>}
          {(viewer.hasPermission('capture:use') || viewer.hasPermission('inventory:write')) && (
            <Box>
              <Typography color="text.secondary" sx={{ mb: 1 }}>
                Not here?
              </Typography>
              <Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: 'wrap' }}>
                {viewer.hasPermission('capture:use') && (
                  <Button variant="outlined" color="inherit" startIcon={<AddIcon />} onClick={() => void add()} sx={ACTION}>
                    Add it from this photo
                  </Button>
                )}
                {same.length === 0 && similar.length === 0 && viewer.hasPermission('inventory:write') && (
                  <Button component={RouterLink} to={words ? `/inventory/new?${new URLSearchParams({ name: words })}` : '/inventory/new'} color="inherit" sx={ACTION}>
                    Add by hand
                  </Button>
                )}
              </Stack>
            </Box>
          )}
        </>
      )}
    </Stack>
  );
}
