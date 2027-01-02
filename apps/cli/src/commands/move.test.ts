import { describe, expect, it } from 'vitest';

import { cli, DRAWER, LOT, movement, OTHER, refusal, ROOM, row, twoRows } from './harness.test-support.js';

const move = { 'POST /movements/move': movement({ total: null }) };

describe('move', () => {
  it('moves a lot to a place named by name', async () => {
    const out = await cli(['move', 'AA batteries', '--to', 'utility room'], move);
    expect(out.code).toBe(0);
    expect(out.stdout).toContain('to Lake cabin/Utility room.');
    expect(out.calls.at(-1)?.body).toEqual({ lotId: LOT, toPlaceId: ROOM });
  });

  it('moves one tracked thing, and prints JSON', async () => {
    const out = await cli(['move', 'Drill', '--to', DRAWER, '--json'], {
      ...move,
      'GET /inventory': { items: [row({ name: 'Drill', assetId: OTHER })], total: 1 },
    });
    expect(out.json()).toMatchObject({ ok: true, command: 'move', item: { assetId: OTHER }, moved: 2 });
    expect(out.calls.at(-1)?.body).toEqual({ assetId: OTHER, toPlaceId: DRAWER });
  });

  it('stops on two matches', async () => {
    const out = await cli(['move', 'AA batteries', '--to', 'Drawer 2'], { 'GET /inventory': { items: twoRows, total: 2 } });
    expect(out.code).toBe(2);
    expect(out.calls.some((call) => call.route.startsWith('POST'))).toBe(false);
  });

  it('exits 2 for a place there is not', async () => {
    expect((await cli(['move', 'AA batteries', '--to', 'Attic'])).code).toBe(2);
  });

  it('exits 3 when not signed in', async () => {
    expect((await cli(['move', 'AA batteries', '--to', 'Drawer 2'], {}, { signedIn: false })).code).toBe(3);
  });

  it('exits 4 when refused', async () => {
    expect((await cli(['move', 'AA batteries', '--to', 'Drawer 2'], { 'POST /movements/move': refusal('SAME_PLACE') })).code).toBe(4);
  });
});
