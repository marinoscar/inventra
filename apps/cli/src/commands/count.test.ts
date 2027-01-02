import { describe, expect, it } from 'vitest';

import { cli, LOT, movement, refusal, twoRows } from './harness.test-support.js';

const adjust = { 'POST /movements/adjust': movement() };

describe('count', () => {
  it('sets what was counted', async () => {
    const out = await cli(['count', 'AA batteries', '4'], adjust);
    expect(out.code).toBe(0);
    expect(out.stdout).toContain('Counted 4 AA batteries');
    expect(out.calls.at(-1)?.body).toEqual({ lotId: LOT, countedQuantity: 4 });
  });

  it('prints JSON, and takes zero', async () => {
    const out = await cli(['count', 'AA batteries', '0', '--json'], adjust);
    expect(out.json()).toMatchObject({ ok: true, command: 'count', counted: 0, total: 4 });
  });

  it('stops on two matches', async () => {
    expect((await cli(['count', 'AA batteries', '4'], { 'GET /inventory': { items: twoRows, total: 2 } })).code).toBe(2);
  });

  it('exits 3 when not signed in', async () => {
    expect((await cli(['count', 'AA batteries', '4'], {}, { signedIn: false })).code).toBe(3);
  });

  it('exits 4 when refused', async () => {
    const out = await cli(['count', 'AA batteries', '4', '--json'], { 'POST /movements/adjust': refusal('PRODUCT_ARCHIVED') });
    expect(out.code).toBe(4);
  });
});
