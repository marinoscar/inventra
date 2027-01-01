import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Alert, Box, Button, Chip, Dialog, IconButton, Stack, Typography, useMediaQuery } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import AddIcon from '@mui/icons-material/Add';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import CheckIcon from '@mui/icons-material/Check';
import DescriptionOutlinedIcon from '@mui/icons-material/DescriptionOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import RemoveIcon from '@mui/icons-material/Remove';

import { addedLabel, altText, isDocument, kindLabel, type Evidence } from './api';
import { Picture } from './Picture';

const MAX = 4;
const SWIPE_PX = 50;
const DOUBLE_TAP_MS = 300;
const FITTED = { scale: 1, x: 0, y: 0 };

type Zoom = typeof FITTED;
const zoomed = (zoom: Zoom, scale: number): Zoom => {
  const next = Math.min(MAX, Math.max(1, scale));
  return next === 1 ? FITTED : { ...zoom, scale: next };
};

/** One picture, whole on dark: pinch, double tap, buttons or + and - zoom; a swipe turns to the next. */
function Stage({ evidence, zoom, setZoom, onStep }: { evidence: Evidence; zoom: Zoom; setZoom: (next: (zoom: Zoom) => Zoom) => void; onStep: (by: number) => void }) {
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef({ startX: 0, startY: 0, pinched: false, lastTap: 0 });

  const down = (event: PointerEvent) => {
    // "Try again" inside the stage keeps its own click.
    if ((event.target as Element).closest('button')) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    event.currentTarget.setPointerCapture?.(event.pointerId);
    if (pointers.current.size === 1) Object.assign(gesture.current, { startX: event.clientX, startY: event.clientY, pinched: false });
    else gesture.current.pinched = true;
  };
  const apart = () => {
    const [a, b] = [...pointers.current.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };
  const move = (event: PointerEvent) => {
    const from = pointers.current.get(event.pointerId);
    if (!from) return;
    const before = apart();
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (before > 0) {
      const ratio = apart() / before;
      setZoom((z) => zoomed(z, z.scale * ratio));
    } else {
      const dx = event.clientX - from.x;
      const dy = event.clientY - from.y;
      setZoom((z) => (z.scale > 1 ? { ...z, x: z.x + dx, y: z.y + dy } : z));
    }
  };
  const up = (event: PointerEvent) => {
    if (!pointers.current.delete(event.pointerId) || pointers.current.size > 0) return;
    const { startX, startY, pinched, lastTap } = gesture.current;
    if (pinched) return;
    const dx = event.clientX - startX;
    const dy = event.clientY - startY;
    if (Math.abs(dx) < 10 && Math.abs(dy) < 10) {
      const now = Date.now();
      const double = now - lastTap < DOUBLE_TAP_MS;
      gesture.current.lastTap = double ? 0 : now;
      if (double) setZoom((z) => zoomed(z, z.scale > 1 ? 1 : 2.5));
    } else if (zoom.scale === 1 && Math.abs(dx) > SWIPE_PX && Math.abs(dx) > Math.abs(dy)) {
      onStep(dx < 0 ? 1 : -1);
    }
  };

  return (
    <Box
      data-testid="stage"
      data-zoom={zoom.scale}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={(event) => pointers.current.delete(event.pointerId)}
      sx={{ position: 'absolute', inset: 0, touchAction: 'none', userSelect: 'none', overflow: 'hidden' }}
    >
      <Box sx={{ width: '100%', height: '100%', transform: `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.scale})` }}>
        <Picture
          picture={evidence.picture}
          alt={altText(evidence)}
          use="whole"
          document={isDocument(evidence)}
          icon={isDocument(evidence) ? <DescriptionOutlinedIcon sx={{ fontSize: 48 }} aria-hidden /> : undefined}
          caption={evidence.picture ? undefined : kindLabel(evidence)}
          sizes={zoom.scale > 1 ? '1920px' : undefined}
          sx={{ bgcolor: '#0b0b0b' }}
        />
      </Box>
    </Box>
  );
}

const overlayChip = { position: 'absolute', bottom: 12, zIndex: 3, fontWeight: 700 } as const;
const zoomButton = { width: 44, height: 44, color: '#fff', bgcolor: 'rgba(0,0,0,0.6)', '&:hover': { bgcolor: 'rgba(0,0,0,0.8)' }, '&.Mui-disabled': { color: 'rgba(255,255,255,0.4)', bgcolor: 'rgba(0,0,0,0.5)' } } as const;

export interface PictureViewerProps {
  title: string;
  items: Evidence[];
  /** The record to open on; the main one when absent. */
  startId?: string;
  mainId: string | null;
  canWrite: boolean;
  /** Set after the main picture changed: Undo is offered while it is. */
  changed: { undo: (() => void) | null } | null;
  error: string | null;
  onRetry: (() => void) | null;
  onUseAsMain: (evidence: Evidence) => void;
  onAdjust: (evidence: Evidence) => void;
  onClose: () => void;
  /** The list is still on its way: the record asked for may not be in `items` yet. */
  loading?: boolean;
  /** Opens the page of one file: what it supports, and removing it. */
  onOpenFile?: (evidence: Evidence) => void;
}

/** Every photo and document of one thing: arrows or swipe to turn, Escape to close. */
export function PictureViewer({ title, items, startId, mainId, canWrite, changed, error, onRetry, onUseAsMain, onAdjust, onClose, loading, onOpenFile }: PictureViewerProps) {
  const theme = useTheme();
  const phone = useMediaQuery(theme.breakpoints.down('sm'));
  const [picked, setPicked] = useState<string | null>(startId ?? mainId);
  const [zoom, setZoom] = useState<Zoom>(FITTED);
  const found = items.findIndex((item) => item.id === picked);
  const index = Math.max(0, found);
  const current = items[index];

  // Choosing another main picture must not turn the page.
  useEffect(() => {
    if (found < 0 && current && !loading) setPicked(current.id);
  }, [found, current, loading]);

  const show = (next: number) => {
    const item = items[(next + items.length) % items.length];
    if (!item) return;
    setZoom(FITTED);
    setPicked(item.id);
  };

  const keys = (event: KeyboardEvent) => {
    if (event.key === 'ArrowRight') show(index + 1);
    else if (event.key === 'ArrowLeft') show(index - 1);
    else if (event.key === '+' || event.key === '=') setZoom((z) => zoomed(z, z.scale + 0.5));
    else if (event.key === '-') setZoom((z) => zoomed(z, z.scale - 0.5));
    else if (event.key === '0') setZoom(FITTED);
  };

  if (!current) return null;
  const isMain = current.id === mainId;
  const photo = current.kind === 'photo' && !isDocument(current);
  // A stand-in shown while the list loads has no date.
  const known = current.createdAt !== '';
  const offerMain = canWrite && photo && !isMain && known;
  const adjustable = canWrite && known && photo && current.picture?.backdrop !== 'white' && Boolean(current.picture?.width && current.picture.height);
  const hint = isMain
    ? `Pinch or double tap to zoom${items.length > 1 ? ', swipe for the next' : ''}.`
    : offerMain
      ? 'The main picture is the one you see in lists, in search and on top of the item.'
      : '';

  return (
    <Dialog
      open
      onClose={onClose}
      onKeyDown={keys}
      fullScreen={phone}
      fullWidth
      maxWidth="md"
      slotProps={{ paper: { 'aria-label': `Pictures of ${title}`, sx: { bgcolor: 'background.default', backgroundImage: 'none' } } }}
    >
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', p: 1 }}>
        <IconButton aria-label="Close" onClick={onClose} sx={{ width: 44, height: 44 }}>
          <ArrowBackIcon />
        </IconButton>
        <Typography variant="h6" component="h2" noWrap>
          {title}
        </Typography>
      </Stack>
      <Box sx={{ position: 'relative', flexShrink: 0, height: { xs: '52vh', sm: '56vh' }, bgcolor: '#0b0b0b' }}>
        <Stage key={current.id} evidence={current} zoom={zoom} setZoom={setZoom} onStep={(by) => show(index + by)} />
        {isMain && <Chip label="Main picture" sx={{ ...overlayChip, left: 12, bgcolor: '#3d3310', color: '#ffd02e' }} />}
        <Chip label={`${index + 1} of ${items.length}`} sx={{ ...overlayChip, right: 12, bgcolor: '#333', color: '#f4f4f2' }} />
        <Stack spacing={1} sx={{ position: 'absolute', top: 12, right: 12, zIndex: 3 }}>
          <IconButton aria-label="Zoom in" onClick={() => setZoom((z) => zoomed(z, z.scale + 0.5))} disabled={zoom.scale >= MAX} sx={zoomButton}>
            <AddIcon />
          </IconButton>
          <IconButton aria-label="Zoom out" onClick={() => setZoom((z) => zoomed(z, z.scale - 0.5))} disabled={zoom.scale <= 1} sx={zoomButton}>
            <RemoveIcon />
          </IconButton>
        </Stack>
      </Box>
      <Stack spacing={2} sx={{ p: 2, overflowY: 'auto' }}>
        {items.length > 1 && (
          <Box component="ul" aria-label="All pictures" sx={{ display: 'flex', gap: 1.25, listStyle: 'none', m: 0, p: 0.5, overflowX: 'auto', flexShrink: 0 }}>
            {items.map((item) => (
              <Box component="li" key={item.id} sx={{ display: 'grid', justifyItems: 'center', alignContent: 'start', gap: 0.5 }}>
                <Box sx={{ position: 'relative' }}>
                  <Picture
                    picture={item.picture}
                    alt={altText(item)}
                    use="list"
                    document={isDocument(item)}
                    icon={isDocument(item) ? <DescriptionOutlinedIcon aria-hidden /> : undefined}
                    retry={false}
                    sx={{ width: 74, ...(item.id === current.id && { outline: '2px solid', outlineColor: '#ffd02e' }) }}
                  />
                  <Box
                    component="button"
                    type="button"
                    aria-label={`Show ${altText(item)}${item.id === mainId ? ', main picture' : ''}`}
                    aria-current={item.id === current.id}
                    onClick={() => show(items.indexOf(item))}
                    sx={{ position: 'absolute', inset: 0, zIndex: 3, border: 0, p: 0, bgcolor: 'transparent', cursor: 'pointer', borderRadius: '12px' }}
                  />
                </Box>
                {item.id === mainId && !isMain && <Chip size="small" label="Main" sx={{ bgcolor: '#3d3310', color: '#ffd02e', fontWeight: 700 }} />}
              </Box>
            ))}
          </Box>
        )}
        {error && (
          <Alert
            severity="error"
            action={
              onRetry && (
                <Button color="inherit" onClick={onRetry} sx={{ minHeight: 44 }}>
                  Retry
                </Button>
              )
            }
          >
            {error}
          </Alert>
        )}
        {changed && (
          <Alert
            role="status"
            severity="success"
            action={
              changed.undo && (
                <Button color="inherit" onClick={changed.undo} sx={{ minHeight: 44 }}>
                  Undo
                </Button>
              )
            }
          >
            Main picture changed
          </Alert>
        )}
        <Box>
          <Typography sx={{ fontWeight: 700, overflowWrap: 'anywhere' }}>{current.title ?? kindLabel(current)}</Typography>
          {known && <Typography color="text.secondary">{`Added ${addedLabel(current.createdAt)}. ${hint}`.trim()}</Typography>}
        </Box>
        {offerMain && (
          <Button variant="contained" startIcon={<CheckIcon />} onClick={() => onUseAsMain(current)} sx={{ minHeight: 48, flexShrink: 0 }}>
            Use as main picture
          </Button>
        )}
        {(adjustable || (known && onOpenFile)) && (
          <Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: 'wrap' }}>
            {adjustable && (
              <Button variant="outlined" color="inherit" startIcon={<EditOutlinedIcon />} onClick={() => onAdjust(current)} sx={{ minHeight: 44 }}>
                Adjust frame
              </Button>
            )}
            {known && onOpenFile && (
              <Button variant="text" color="inherit" onClick={() => onOpenFile(current)} sx={{ minHeight: 44 }}>
                What it supports
              </Button>
            )}
          </Stack>
        )}
      </Stack>
    </Dialog>
  );
}
