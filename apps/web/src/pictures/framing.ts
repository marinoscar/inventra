// How a picture sits in a filled frame: pure arithmetic, no DOM.
//
// Picture coordinates run 0..1 over the whole picture, as `focus` is saved.
// A frame is filled (never letterboxed). It is centred on the focus and clamped
// to the picture's edges, so a thing that fits the frame is wholly inside it.
// A focus much smaller than the frame zooms in, until it spans CONTEXT of the
// frame; this is also how a zoom chosen in "Adjust frame" is saved in `focus`.

export interface Size {
  width: number;
  height: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The picture's size and position, as fractions of the frame (1 = the frame's width or height). */
export interface Framing {
  left: number;
  top: number;
  width: number;
  height: number;
  /** 1 is the least that fills the frame. */
  zoom: number;
  /** The part of the picture the frame shows, in picture coordinates. */
  window: Rect;
}

/** What "Adjust frame" works with: where the frame looks, and how close. */
export interface View {
  cx: number;
  cy: number;
  zoom: number;
}

export const CONTEXT = 0.5;
export const MAX_ZOOM = 4;

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/** The largest part of the picture with the frame's shape. */
export function coverWindow(picture: Size, frame: Size): { w: number; h: number } {
  const ratio = (frame.width * picture.height) / (frame.height * picture.width);
  return ratio < 1 ? { w: ratio, h: 1 } : { w: 1, h: 1 / ratio };
}

const zoomFor = (focus: Rect, base: { w: number; h: number }) =>
  clamp(CONTEXT / Math.max(focus.w / base.w, focus.h / base.h), 1, MAX_ZOOM);

/**
 * Where the picture goes in a frame of this shape. `anchor: 'top'` is for a
 * document with no focus: its top is shown, where the shop's name is.
 */
export function frameImage(picture: Size, focus: Rect | null, frame: Size, anchor: 'center' | 'top' = 'center'): Framing {
  const base = coverWindow(picture, frame);
  const zoom = focus ? zoomFor(focus, base) : 1;
  const w = base.w / zoom;
  const h = base.h / zoom;
  const cx = focus ? focus.x + focus.w / 2 : 0.5;
  const cy = focus ? focus.y + focus.h / 2 : anchor === 'top' ? 0 : 0.5;
  const x = clamp(cx - w / 2, 0, 1 - w);
  const y = clamp(cy - h / 2, 0, 1 - h);
  return { left: -x / w || 0, top: -y / h || 0, width: 1 / w, height: 1 / h, zoom, window: { x, y, w, h } };
}

/** The view brought inside the picture and the allowed zoom. */
export function clampView(picture: Size, frame: Size, view: View): View {
  const base = coverWindow(picture, frame);
  const zoom = clamp(view.zoom, 1, MAX_ZOOM);
  const halfW = base.w / zoom / 2;
  const halfH = base.h / zoom / 2;
  return { zoom, cx: clamp(view.cx, halfW, 1 - halfW), cy: clamp(view.cy, halfH, 1 - halfH) };
}

/** The `focus` to save so that `frameImage` shows this view again. */
export function focusFor(picture: Size, frame: Size, view: View): Rect {
  const base = coverWindow(picture, frame);
  const { cx, cy, zoom } = clampView(picture, frame, view);
  const w = (base.w * CONTEXT) / zoom;
  const h = (base.h * CONTEXT) / zoom;
  const round = (n: number) => Math.round(n * 1e4) / 1e4;
  return { x: round(cx - w / 2), y: round(cy - h / 2), w: round(w), h: round(h) };
}
