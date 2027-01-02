// "Add photos": choose, take, drop or paste, then watch each one upload
// (docs/images/mock/phone-upload.png). Pages and the Capture flow place it and
// say what the files are linked to. The camera is the device's own.
import { useCallback, useEffect, useRef, useState, type ChangeEvent, type DragEvent, type ReactNode } from 'react';
import { Alert, Box, Button, ButtonBase, CircularProgress, IconButton, LinearProgress, Link, Stack, Typography, useMediaQuery, type SxProps, type Theme } from '@mui/material';
import { alpha } from '@mui/material/styles';
import ArrowBackIosNewIcon from '@mui/icons-material/ArrowBackIosNew';
import AddIcon from '@mui/icons-material/Add';
import CloseIcon from '@mui/icons-material/Close';
import DescriptionOutlinedIcon from '@mui/icons-material/DescriptionOutlined';
import ImageOutlinedIcon from '@mui/icons-material/ImageOutlined';
import PhotoCameraOutlinedIcon from '@mui/icons-material/PhotoCameraOutlined';
import { usePlatformHost } from '@marinoscar/platform-web/core';
import { createStorageObjectsClient } from '@marinoscar/platform-web/storage/headless';
import { Link as RouterLink } from 'react-router-dom';

import { fileType } from './preparePhoto';
import { LEAVE_QUESTION, useUploadQueue, type Evidence, type UploadItem, type UseUploadQueueOptions } from './useUploadQueue';

export interface PhotoUploaderProps extends Omit<UseUploadQueueOptions, 'onStorageUnavailable'> {
  title?: string;
  /** No heading and back arrow: the page has its own. `title` still names the section. */
  bare?: boolean;
  /** Also accept PDF documents. */
  allowDocuments?: boolean;
  /** What the buttons and counts call them; by default "files" when documents are accepted. */
  noun?: 'photos' | 'files';
  /** Shows the back arrow and Cancel. */
  onCancel?: () => void;
  /** What comes next, given what was saved. Without it there is no such button. */
  primaryAction?: { label: string; onClick: (saved: Evidence[]) => void; disabled?: boolean; /** Wait until every file is saved. */ waitForAll?: boolean };
  /** No more than this many files. */
  maxFiles?: number;
  /** Files chosen on another screen, asked for once uploading is possible. */
  takeFiles?: () => File[];
  /** Between the files and the buttons. */
  children?: ReactNode;
  /**
   * The Capture screen's shape (phone-capture-choose.png): a heading of its own
   * (`header`, given what Back does), a count, small square tiles, and the
   * main button at the bottom.
   */
  compact?: { header: (back: () => void) => ReactNode };
}

const action = { minHeight: 48, borderRadius: 2.5 } as const;

function Chip({ tone, children }: { tone: 'primary' | 'error'; children: string }) {
  return (
    <Box
      component="span"
      sx={(theme) => ({
        display: 'inline-flex',
        alignItems: 'center',
        minHeight: 36,
        px: 1.5,
        borderRadius: 5,
        typography: 'body2',
        fontWeight: 700,
        textAlign: 'left',
        color: theme.palette.mode === 'dark' || tone === 'error' ? theme.palette[tone].main : theme.palette.text.primary,
        bgcolor: alpha(theme.palette[tone].main, 0.18),
      })}
    >
      {children}
    </Box>
  );
}

/** The chosen file as the browser holds it, before it is stored. */
function LocalPreview({ item, onBroken, sx }: { item: { previewUrl: string }; onBroken: () => void; sx: SxProps<Theme> }) {
  return <Box component="img" src={item.previewUrl} alt="" onError={onBroken} sx={sx} />;
}

function Tile({ item, onRetry, onCancel }: { item: UploadItem; onRetry: () => void; onCancel: () => void }) {
  const [broken, setBroken] = useState(false);
  const Fallback = item.previewUrl ? ImageOutlinedIcon : DescriptionOutlinedIcon;
  return (
    <Box component="li" aria-label={item.name} sx={{ position: 'relative', bgcolor: 'background.paper', borderRadius: 3, p: { xs: 1.5, sm: 2 }, minWidth: 0 }}>
      <Box sx={{ height: 140, display: 'grid', placeItems: 'center', mb: 1.5 }}>
        {item.previewUrl && !broken ? (
          <LocalPreview item={{ previewUrl: item.previewUrl }} onBroken={() => setBroken(true)} sx={{ maxWidth: '100%', maxHeight: '100%', borderRadius: 1 }} />
        ) : (
          <Fallback sx={{ fontSize: 64, color: 'text.secondary' }} />
        )}
      </Box>
      {item.status !== 'saved' && !item.recording && (
        <IconButton aria-label={`Cancel ${item.name}`} onClick={onCancel} sx={{ position: 'absolute', top: 4, right: 4, width: 44, height: 44 }}>
          <CloseIcon fontSize="small" />
        </IconButton>
      )}
      <Box sx={{ minHeight: 44 }}>
        {item.status === 'waiting' && (
          <Typography variant="body2" color="text.secondary">
            Waiting
          </Typography>
        )}
        {item.status === 'uploading' && (
          <>
            <LinearProgress
              variant="determinate"
              value={item.progress}
              aria-label={`Uploading ${item.name}`}
              sx={{ height: 8, borderRadius: 4, mb: 1 }}
            />
            <Typography variant="body2" color="text.secondary">
              {item.progress < 100 ? `${item.progress}%` : 'Saving'}
            </Typography>
          </>
        )}
        {item.status === 'saved' && <Chip tone="primary">{item.evidence?.duplicate ? 'Already saved' : 'Saved'}</Chip>}
        {item.status === 'failed' && (
          <>
            <ButtonBase onClick={onRetry} sx={{ minHeight: 44, borderRadius: 5 }}>
              <Chip tone="error">Failed. Tap to retry</Chip>
            </ButtonBase>
            <Typography variant="caption" color="text.secondary" component="p">
              {item.error}
            </Typography>
          </>
        )}
      </Box>
    </Box>
  );
}

/** A square thumbnail; what is wrong or still to do is said on it. */
function SmallTile({ item, onRetry, onCancel }: { item: UploadItem; onRetry: () => void; onCancel: () => void }) {
  const [broken, setBroken] = useState(false);
  return (
    <Box component="li" aria-label={item.name} sx={{ position: 'relative', aspectRatio: '1 / 1', bgcolor: 'background.paper', borderRadius: '14px', overflow: 'hidden', minWidth: 0, display: 'grid', placeItems: 'center' }}>
      {item.previewUrl && !broken ? (
        <LocalPreview item={{ previewUrl: item.previewUrl }} onBroken={() => setBroken(true)} sx={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />
      ) : (
        <ImageOutlinedIcon sx={{ color: 'text.secondary' }} />
      )}
      {item.status !== 'saved' && !item.recording && (
        <IconButton aria-label={`Cancel ${item.name}`} onClick={onCancel} sx={{ position: 'absolute', top: 0, right: 0, width: 44, height: 44, color: '#fff', bgcolor: 'rgba(0,0,0,0.55)', '&:hover': { bgcolor: 'rgba(0,0,0,0.7)' } }}>
          <CloseIcon fontSize="small" />
        </IconButton>
      )}
      {item.status === 'uploading' && (
        <LinearProgress variant="determinate" value={item.progress} aria-label={`Uploading ${item.name}`} sx={{ position: 'absolute', left: 6, right: 6, bottom: 6, height: 6, borderRadius: 3 }} />
      )}
      {item.status === 'failed' && (
        <ButtonBase focusRipple onClick={onRetry} title={item.error} sx={{ position: 'absolute', left: 0, right: 0, bottom: 0, minHeight: 44, bgcolor: 'rgba(0,0,0,0.75)', color: 'error.main', typography: 'caption', fontWeight: 700 }}>
          Failed. Tap to retry
        </ButtonBase>
      )}
      {item.status === 'saved' && item.evidence?.duplicate && (
        <Box component="span" sx={{ position: 'absolute', left: 0, right: 0, bottom: 0, bgcolor: 'rgba(0,0,0,0.75)', color: '#fff', typography: 'caption', textAlign: 'center' }}>
          Already saved
        </Box>
      )}
    </Box>
  );
}

export function PhotoUploader({ compact, title = 'Add photos', bare = false, allowDocuments = false, noun: called, onCancel, primaryAction, maxFiles, takeFiles, children, ...options }: PhotoUploaderProps) {
  const { api, viewer } = usePlatformHost();
  const [storage, setStorage] = useState<'checking' | 'ready' | 'off'>('checking');
  const [refused, setRefused] = useState(false);
  const camera = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const touch = useMediaQuery('(any-pointer: coarse)');

  const checkStorage = useCallback(() => {
    createStorageObjectsClient(api)
      .status()
      // A check that itself fails hides nothing: an upload then says what is wrong.
      .then(({ configured }) => setStorage(configured ? 'ready' : 'off'))
      .catch(() => setStorage('ready'));
  }, [api]);
  useEffect(checkStorage, [checkStorage]);

  const { items, add, retry, cancel, cancelAll, unsaved } = useUploadQueue({ ...options, onStorageUnavailable: checkStorage });
  const canWrite = viewer.hasPermission('inventory:write');
  const open = canWrite && storage === 'ready';

  const [full, setFull] = useState(false);
  const chosen = useRef(0);
  chosen.current = items.length;
  const choose = useCallback(
    (files: Iterable<File>) => {
      const all = Array.from(files);
      const wanted = all.filter((file) => {
        const type = fileType(file);
        return type.startsWith('image/') || (allowDocuments && type === 'application/pdf');
      });
      setRefused(wanted.length < all.length);
      const room = maxFiles === undefined ? wanted.length : Math.max(0, maxFiles - chosen.current);
      setFull(wanted.length > room);
      if (room && wanted.length) add(wanted.slice(0, room));
    },
    [add, allowDocuments, maxFiles],
  );

  // After a tick, so that a screen mounted twice in development takes them once.
  useEffect(() => {
    if (!open || !takeFiles) return;
    const timer = setTimeout(() => {
      const waiting = takeFiles();
      if (waiting.length) choose(waiting);
    });
    return () => clearTimeout(timer);
  }, [open, takeFiles, choose]);

  useEffect(() => {
    if (!open) return;
    const paste = (event: ClipboardEvent) => {
      const files = event.clipboardData?.files;
      if (!files?.length) return;
      event.preventDefault();
      choose(Array.from(files));
    };
    document.addEventListener('paste', paste);
    return () => document.removeEventListener('paste', paste);
  }, [open, choose]);

  const changed = (event: ChangeEvent<HTMLInputElement>) => {
    choose(Array.from(event.target.files ?? []));
    // So choosing the same file again is a change.
    event.target.value = '';
  };
  const dropped = (event: DragEvent) => {
    event.preventDefault();
    if (open) choose(Array.from(event.dataTransfer.files));
  };

  if (!canWrite) return null;

  const saved = items.flatMap((item) => (item.evidence ? [item.evidence] : []));
  const pending = items.some((item) => item.status !== 'saved');
  const back = () => {
    if (unsaved() && !window.confirm(LEAVE_QUESTION)) return;
    cancelAll();
    onCancel?.();
  };
  const noun = called ?? (allowDocuments ? 'files' : 'photos');

  return (
    <Box component="section" aria-label={title} onDragOver={(event: DragEvent) => event.preventDefault()} onDrop={dropped}>
      {compact?.header(back)}
      {!bare && !compact && (
        <Stack direction="row" sx={{ alignItems: 'center', gap: 1, mb: 3 }}>
          {onCancel && (
            <IconButton aria-label="Back" onClick={back} sx={{ width: 44, height: 44 }}>
              <ArrowBackIosNewIcon fontSize="small" />
            </IconButton>
          )}
          <Typography variant="h5" component="h2">
            {title}
          </Typography>
        </Stack>
      )}

      {storage === 'checking' && <CircularProgress aria-label="Loading" />}
      {storage === 'off' && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          Storage is not set up, so {noun} cannot be saved yet. An administrator can set it up in{' '}
          {viewer.hasPermission('storage_config:read') ? (
            <Link component={RouterLink} to="/admin/settings/storage">
              Administration, Storage
            </Link>
          ) : (
            'Administration, Storage'
          )}
          .
        </Alert>
      )}
      {compact && (
        <>
          <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'baseline', gap: 2, mt: 3, mb: 1.5 }}>
            <Typography component="h2" sx={{ fontWeight: 700, fontSize: '1.05rem' }}>
              {items.length ? `${items.length} ${items.length === 1 ? 'photo' : 'photos'}` : 'Photos'}
            </Typography>
            {maxFiles !== undefined && <Typography color="text.secondary">Up to {maxFiles}</Typography>}
          </Stack>
          {items.length > 0 && (
            <Box component="ul" sx={{ listStyle: 'none', m: 0, mb: 2, p: 0, display: 'grid', gap: 1, gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
              {items.map((item) => (
                <SmallTile key={item.id} item={item} onRetry={() => retry(item.id)} onCancel={() => cancel(item.id)} />
              ))}
            </Box>
          )}
        </>
      )}
      {open && (
        <Stack direction="row" sx={{ flexWrap: 'wrap', alignItems: 'center', gap: 1.5, mb: 2 }}>
          {touch && (
            <Button variant="outlined" color={compact ? 'inherit' : 'primary'} startIcon={<PhotoCameraOutlinedIcon />} onClick={() => camera.current?.click()} sx={compact ? { ...action, borderColor: 'divider' } : action}>
              {compact ? 'Take a photo' : 'Take photo'}
            </Button>
          )}
          <Button variant="outlined" color={compact ? 'inherit' : 'primary'} sx={compact ? { ...action, borderColor: 'divider' } : action} startIcon={compact ? <AddIcon /> : <ImageOutlinedIcon />} onClick={() => picker.current?.click()}>
            Choose {noun}
          </Button>
          {!touch && (
            <Typography variant="body2" color="text.secondary">
              or drop or paste them here
            </Typography>
          )}
          <input ref={camera} type="file" accept="image/*" capture="environment" hidden data-testid="camera-input" onChange={changed} />
          <input
            ref={picker}
            type="file"
            accept={allowDocuments ? 'image/*,application/pdf' : 'image/*'}
            multiple
            hidden
            data-testid="file-input"
            onChange={changed}
          />
        </Stack>
      )}
      {refused && (
        <Alert severity="info" sx={{ mb: 2 }} onClose={() => setRefused(false)}>
          Only {allowDocuments ? 'photos and PDF documents' : 'photos'} can be added here.
        </Alert>
      )}

      {full && (
        <Alert severity="info" sx={{ mb: 2 }} onClose={() => setFull(false)}>
          Up to {maxFiles} {noun} at a time.
        </Alert>
      )}

      {compact && pending && (
        <Box role="status" sx={{ mb: 2 }}>
          <Typography variant="body2" color="text.secondary">
            Keep Inventra open while photos upload. {items.filter((item) => item.status === 'saved').length} of {items.length} saved. Location data is removed from every photo.
          </Typography>
        </Box>
      )}

      {!compact && items.length > 0 && (
        <>
          <Box
            component="ul"
            sx={{ listStyle: 'none', m: 0, p: 0, display: 'grid', gap: 2, gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', sm: 'repeat(auto-fill, minmax(200px, 1fr))' } }}
          >
            {items.map((item) => (
              <Tile key={item.id} item={item} onRetry={() => retry(item.id)} onCancel={() => cancel(item.id)} />
            ))}
          </Box>
          <Box role="status" sx={{ mt: 2, p: 2, border: 1, borderColor: 'divider', borderRadius: 3 }}>
            <Typography sx={{ fontWeight: 700 }}>
              {items.filter((item) => item.status === 'saved').length} of {items.length} saved
            </Typography>
            <Typography color="text.secondary">
              {pending ? 'Keep this screen open until they are saved.' : 'You can leave this screen.'} Location data is removed from every photo.
            </Typography>
          </Box>
        </>
      )}

      {children}

      {compact && primaryAction && storage !== 'off' && (
        <Box sx={{ position: { xs: 'sticky', sm: 'static' }, bottom: 'calc(56px + env(safe-area-inset-bottom, 0px))', zIndex: 3, bgcolor: 'background.default', py: 1.5, mt: 1.5 }}>
          <Button variant="contained" fullWidth sx={{ ...action, minHeight: 52, borderRadius: '14px' }} disabled={saved.length === 0 || primaryAction.disabled || (primaryAction.waitForAll && pending)} onClick={() => primaryAction.onClick(saved)}>
            {primaryAction.label}
          </Button>
        </Box>
      )}
      {!compact && (onCancel || primaryAction || pending) && (
        <Stack direction="row" useFlexGap sx={{ gap: 2, mt: 3, flexWrap: 'wrap' }}>
          {(onCancel || pending) && (
            <Button
              variant="outlined"
              color="inherit"
              sx={{ ...action, px: 4 }}
              onClick={() => {
                cancelAll();
                onCancel?.();
              }}
            >
              Cancel
            </Button>
          )}
          {primaryAction && (storage !== 'off' || saved.length > 0) && (
            <Button variant="contained" sx={{ ...action, flex: 1 }} disabled={saved.length === 0 || primaryAction.disabled || (primaryAction.waitForAll && pending)} onClick={() => primaryAction.onClick(saved)}>
              {primaryAction.label}
            </Button>
          )}
        </Stack>
      )}
    </Box>
  );
}
