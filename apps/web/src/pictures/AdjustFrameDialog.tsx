import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Slider, Stack, Typography, useMediaQuery } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import { isPlatformApiError, usePlatformHost } from '@marinoscar/platform-web/core';

import { saveFocus, type Evidence, type PictureData } from './api';
import { MAX_ZOOM, clampView, coverWindow, focusFor, frameImage, type Rect, type Size, type View } from './framing';
import { Picture } from './Picture';

const SQUARE = { width: 1, height: 1 };
const FRAMES = [
  { use: 'list', label: 'List frame, 1:1', frame: SQUARE },
  { use: 'card', label: 'Card frame, 4:3', frame: { width: 4, height: 3 } },
] as const;
const STEP = 0.05;

function viewOf(size: Size, focus: Rect | null): View {
  if (!focus) return { cx: 0.5, cy: 0.5, zoom: 1 };
  return clampView(size, SQUARE, { cx: focus.x + focus.w / 2, cy: focus.y + focus.h / 2, zoom: frameImage(size, focus, SQUARE).zoom });
}

export interface AdjustFrameDialogProps {
  picture: PictureData;
  alt: string;
  onSaved: (evidence: Evidence) => void;
  onClose: () => void;
}

/** Drag and zoom inside the two frames a picture is cropped to. Only `focus` is saved; the photo stays as it was. */
export function AdjustFrameDialog({ picture, alt, onSaved, onClose }: AdjustFrameDialogProps) {
  const { api } = usePlatformHost();
  const theme = useTheme();
  const phone = useMediaQuery(theme.breakpoints.down('sm'));
  const size = { width: picture.width ?? 1, height: picture.height ?? 1 };
  const [focus, setFocus] = useState<Rect | null>(picture.focus);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const view = viewOf(size, focus);

  const look = (next: View) => setFocus(focusFor(size, SQUARE, next));

  /** Moves the picture by a fraction of the frame: it follows the finger. */
  const pan = (dx: number, dy: number, frame: Size) => {
    const base = coverWindow(size, frame);
    look({ ...view, cx: view.cx - (dx * base.w) / view.zoom, cy: view.cy - (dy * base.h) / view.zoom });
  };

  const handlers = (frame: Size) => ({
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      drag.current = { x: event.clientX, y: event.clientY };
      event.currentTarget.setPointerCapture?.(event.pointerId);
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      if (!drag.current) return;
      const box = event.currentTarget.getBoundingClientRect();
      pan((event.clientX - drag.current.x) / (box.width || 1), (event.clientY - drag.current.y) / (box.height || 1), frame);
      drag.current = { x: event.clientX, y: event.clientY };
    },
    onPointerUp: () => (drag.current = null),
    onPointerCancel: () => (drag.current = null),
    onKeyDown: (event: KeyboardEvent) => {
      // An arrow looks that way.
      const moves: Record<string, [number, number]> = { ArrowLeft: [STEP, 0], ArrowRight: [-STEP, 0], ArrowUp: [0, STEP], ArrowDown: [0, -STEP] };
      const move = moves[event.key];
      if (move) {
        event.preventDefault();
        pan(...move, frame);
      }
    },
  });

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      onSaved(await saveFocus(api, picture.evidenceId, focus));
    } catch (e) {
      setError(isPlatformApiError(e) ? e.message : 'Could not reach the server. Try again.');
      setBusy(false);
    }
  };

  return (
    <Dialog open onClose={onClose} fullScreen={phone} fullWidth maxWidth="sm">
      <DialogTitle>Adjust frame</DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          <Typography color="text.secondary">Drag the picture, or use the arrow keys. The photo itself is not changed.</Typography>
          <Box sx={{ display: 'grid', gap: 2, alignItems: 'start', gridTemplateColumns: { xs: '1fr', sm: '3fr 4fr' } }}>
            {FRAMES.map(({ use, label, frame }) => (
              <Box key={use}>
                <Typography variant="body2" color="text.secondary">
                  {label}
                </Typography>
                <Box role="group" aria-label={label} tabIndex={0} {...handlers(frame)} sx={{ touchAction: 'none', cursor: 'grab', userSelect: 'none' }}>
                  <Picture picture={picture} alt={`${alt}, ${label}`} use={use} focus={focus} sizes="400px" sx={{ width: '100%', borderRadius: 3 }} />
                </Box>
              </Box>
            ))}
          </Box>
          <Box sx={{ px: 1 }}>
            <Typography variant="body2" color="text.secondary">
              Zoom
            </Typography>
            <Slider aria-label="Zoom" min={1} max={MAX_ZOOM} step={0.1} value={view.zoom} onChange={(_, zoom) => look({ ...view, zoom: zoom as number })} />
          </Box>
          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap' }}>
        <Button color="inherit" onClick={() => setFocus(null)} sx={{ minHeight: 44, mr: 'auto' }}>
          Reset
        </Button>
        <Button color="inherit" onClick={onClose} sx={{ minHeight: 44 }}>
          Cancel
        </Button>
        <Button variant="contained" onClick={() => void save()} disabled={busy} sx={{ minHeight: 44 }}>
          Save
        </Button>
      </DialogActions>
    </Dialog>
  );
}
