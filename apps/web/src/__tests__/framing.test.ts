import { CONTEXT, MAX_ZOOM, clampView, focusFor, frameImage, type Rect, type Size } from '../pictures/framing';

const square = { width: 1, height: 1 };
const card = { width: 4, height: 3 };
const tall: Size = { width: 900, height: 1600 };
const wide: Size = { width: 1600, height: 900 };

/** The thing is wholly inside what the frame shows. */
function holds(window: Rect, thing: Rect) {
  expect(window.x).toBeLessThanOrEqual(thing.x + 1e-9);
  expect(window.y).toBeLessThanOrEqual(thing.y + 1e-9);
  expect(window.x + window.w).toBeGreaterThanOrEqual(thing.x + thing.w - 1e-9);
  expect(window.y + window.h).toBeGreaterThanOrEqual(thing.y + thing.h - 1e-9);
}

/** The frame is filled: the picture reaches every edge. */
function filled({ left, top, width, height }: ReturnType<typeof frameImage>) {
  expect(left).toBeLessThanOrEqual(1e-9);
  expect(top).toBeLessThanOrEqual(1e-9);
  expect(left + width).toBeGreaterThanOrEqual(1 - 1e-9);
  expect(top + height).toBeGreaterThanOrEqual(1 - 1e-9);
}

describe('frameImage', () => {
  it('fills the middle of a picture that has no focus', () => {
    expect(frameImage(wide, null, square)).toMatchObject({ left: -(7 / 18), top: 0, width: 16 / 9, height: 1, zoom: 1 });
    const framing = frameImage(tall, null, card);
    expect(framing.window.y).toBeCloseTo((1 - framing.window.h) / 2);
    filled(framing);
  });

  it('anchors a document to its top', () => {
    expect(frameImage(tall, null, card, 'top').top).toBe(0);
  });

  it.each([
    ['tall', tall, { x: 0.3, y: 0.7, w: 0.4, h: 0.25 }],
    ['wide, thing at the side', wide, { x: 0.65, y: 0.2, w: 0.3, h: 0.6 }],
    ['thing at the left edge', wide, { x: 0, y: 0.2, w: 0.3, h: 0.6 }],
    ['thing at the right edge', wide, { x: 0.7, y: 0.2, w: 0.3, h: 0.6 }],
    ['thing at the top edge', tall, { x: 0.2, y: 0, w: 0.6, h: 0.3 }],
    ['thing at the bottom edge', tall, { x: 0.2, y: 0.7, w: 0.6, h: 0.3 }],
    ['a small thing in a corner', wide, { x: 0.9, y: 0.9, w: 0.1, h: 0.1 }],
  ])('keeps the thing in both frames: %s', (_, size, thing) => {
    for (const frame of [square, card]) {
      const framing = frameImage(size, thing, frame);
      filled(framing);
      holds(framing.window, thing);
    }
  });

  it('centres on a thing larger than the frame, without zooming out', () => {
    const framing = frameImage(wide, { x: 0.05, y: 0, w: 0.9, h: 1 }, square);
    expect(framing.zoom).toBe(1);
    expect(framing.window.x + framing.window.w / 2).toBeCloseTo(0.5);
    filled(framing);
  });

  it('comes closer to a small thing, but never past the limit', () => {
    expect(frameImage(square, { x: 0.4, y: 0.4, w: CONTEXT / 2, h: 0.1 }, square).zoom).toBeCloseTo(2);
    expect(frameImage(square, { x: 0.5, y: 0.5, w: 0, h: 0 }, square).zoom).toBe(MAX_ZOOM);
  });
});

describe('focusFor', () => {
  it.each([1, 1.5, 3, MAX_ZOOM])('is read back as the same view at zoom %s', (zoom) => {
    const view = clampView(tall, square, { cx: 0.4, cy: 0.8, zoom });
    const framing = frameImage(tall, focusFor(tall, square, view), square);
    expect(framing.zoom).toBeCloseTo(zoom, 2);
    expect(framing.window.x + framing.window.w / 2).toBeCloseTo(view.cx, 3);
    expect(framing.window.y + framing.window.h / 2).toBeCloseTo(view.cy, 3);
  });

  it('never leaves the picture', () => {
    const focus = focusFor(wide, square, { cx: 5, cy: -5, zoom: 9 });
    expect(focus.x + focus.w).toBeLessThanOrEqual(1);
    expect(focus.y).toBeGreaterThanOrEqual(0);
  });
});
