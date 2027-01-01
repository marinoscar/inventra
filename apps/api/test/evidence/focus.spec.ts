// Who may replace a frame (`person` over `ai` over `auto`), and that the
// automatic one is wide enough never to zoom a thumbnail in.
import type { Prisma } from '@prisma/client';

import { applyFocus, mayReplaceFocus, type FocusSource } from '../../src/domain/evidence/evidence.focus';
import { AUTO_FOCUS_SIDE, autoFocus } from '../../src/domain/evidence/evidence.render';

const current: (FocusSource | null)[] = [null, 'auto', 'ai', 'person'];

describe('the frame of a picture', () => {
  it.each([
    ['person', [true, true, true, true]],
    ['ai', [true, true, true, false]],
    ['auto', [true, true, false, false]],
  ] as const)('from %s replaces only a source no better', async (next, allowed) => {
    expect(current.map((from) => mayReplaceFocus(from, next))).toEqual(allowed);

    // The one statement that saves it says the same.
    let where: { OR: [{ focusSource: null }, { focusSource: { in: FocusSource[] } }] } | undefined;
    const tx = {
      evidence: {
        updateMany: async (args: { where: typeof where }) => {
          where = args.where;
          return { count: 1 };
        },
      },
    } as unknown as Prisma.TransactionClient;
    await applyFocus(tx, 'an-id', { x: 0, y: 0, w: 1, h: 1 }, next);
    const matches = current.map((from) => (from === null ? true : where!.OR[1].focusSource.in.includes(from)));
    expect(matches).toEqual(allowed);
  });

  it('chosen automatically stays inside the picture and is never tight', () => {
    // The web app zooms in on a frame narrower than half of what it fills.
    expect(AUTO_FOCUS_SIDE).toBeGreaterThanOrEqual(0.5);
    for (const [x, y] of [[0, 0], [1, 1], [0.5, 0.5], [0.95, 0.1]] as const) {
      const frame = autoFocus(x, y);
      expect(frame.w).toBe(AUTO_FOCUS_SIDE);
      expect(frame.h).toBe(AUTO_FOCUS_SIDE);
      expect(frame.x).toBeGreaterThanOrEqual(0);
      expect(frame.y).toBeGreaterThanOrEqual(0);
      expect(frame.x + frame.w).toBeLessThanOrEqual(1);
      expect(frame.y + frame.h).toBeLessThanOrEqual(1);
    }
    expect(autoFocus(0.5, 0.5)).toEqual({ x: 0.2, y: 0.2, w: 0.6, h: 0.6 });
  });
});
