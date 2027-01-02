import { useRef } from 'react';
import { Box, ButtonBase } from '@mui/material';

import { CONTEXT, type Rect } from '../../pictures/framing';
import { Picture } from '../../pictures/Picture';
import type { CapturePhoto } from './api';

/** How long a press is held before it counts as holding. */
const HOLD_MS = 500;

/** A focus is shown with room around it; for a thumbnail the box itself should fill the square. */
export const tight = ({ x, y, w, h }: Rect): Rect => {
  const by = CONTEXT * 1.15;
  return { x: x + (w * (1 - by)) / 2, y: y + (h * (1 - by)) / 2, w: w * by, h: h * by };
};

export const framed = (photo: CapturePhoto | undefined, box: Rect | null | undefined) =>
  photo?.picture && box ? { ...photo.picture, focus: tight(box) } : photo?.picture;

export interface PhotoButtonProps {
  photo: CapturePhoto;
  box: Rect | null;
  label: string;
  onClick: () => void;
  pressed?: boolean;
  size?: number;
}

/**
 * A photo as a button: a tap or Enter does it, and so does holding it (or the
 * context menu), for those who try that.
 */
export function PhotoButton({ photo, box, label, onClick, pressed, size = 64 }: PhotoButtonProps) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const held = useRef(false);
  const stop = () => clearTimeout(timer.current);
  const hold = () => {
    stop();
    held.current = true;
    onClick();
  };
  return (
    <ButtonBase
      focusRipple
      aria-label={label}
      aria-pressed={pressed}
      // A hold that never ended in a click must not swallow the next key press.
      onKeyDown={() => {
        held.current = false;
      }}
      onPointerDown={() => {
        held.current = false;
        stop();
        timer.current = setTimeout(hold, HOLD_MS);
      }}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={(event) => {
        event.preventDefault();
        if (!held.current) hold();
      }}
      // The click that ends a hold has been answered already.
      onClick={() => {
        stop();
        if (held.current) held.current = false;
        else onClick();
      }}
      sx={{ flexShrink: 0, borderRadius: '14px', p: '2px', border: 2, borderColor: pressed ? 'primary.main' : 'transparent', WebkitTouchCallout: 'none', '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main' } }}
    >
      <Box component="span" aria-hidden sx={{ display: 'block', pointerEvents: 'none' }}>
        <Picture picture={framed(photo, box)} alt="" use="list" retry={false} sx={{ width: size }} />
      </Box>
    </ButtonBase>
  );
}
