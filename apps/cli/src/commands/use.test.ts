import { describe, expect, it, vi } from 'vitest';

import { terminal } from '../inventory/resolve.js';
import { cli, LOT, lot, movement, OTHER, PRODUCT, refusal, ROOM, row, twoRows } from './harness.test-support.js';

const use = { 'POST /movements/use': movement() };

describe('use', () => {
  it('uses some and says how to undo it', async () => {
    const out = await cli(['use', 'AA batteries', '--quantity', '2'], use);
    expect(out.code).toBe(0);
    expect(out.stdout).toContain('4 left in Lake cabin/Utility room/Drawer 2');
    expect(out.stdout).toContain('Undo: inventra undo');
    expect(out.calls.at(-1)?.body).toEqual({ lotId: LOT, quantity: 2 });
  });

  it('prints JSON', async () => {
    const out = await cli(['use', PRODUCT, '--json'], use);
    expect(out.json()).toMatchObject({ ok: true, command: 'use', used: 1, total: 4, lot: { id: LOT, quantity: 4 } });
  });

  const foil = { 'GET /inventory': { items: [row({ name: 'Aluminium foil' })], total: 1 } };

  it('never acts on part of a name', async () => {
    const out = await cli(['use', 'oil', '--json'], { ...use, ...foil });
    expect(out.code).toBe(2);
    expect(out.json().error).toMatchObject({ code: 'NOT_EXACT', candidates: [{ id: PRODUCT }] });
    expect(out.calls.some((call) => call.route.startsWith('POST'))).toBe(false);
  });

  it('keeps the place of Place/Item', async () => {
    const elsewhere = { ...lot, id: OTHER, placeId: ROOM };
    const out = await cli(['use', 'Drawer 2/AA batteries'], {
      ...use,
      'GET /inventory?q=Drawer 2/AA batteries': { items: [], total: 0 },
      [`GET /products/${PRODUCT}`]: { id: PRODUCT, name: 'AA batteries', unit: 'each', totalQuantity: 12, lots: [lot, elsewhere] },
    });
    expect(out.calls.at(-1)?.body).toEqual({ lotId: LOT, quantity: 1 });
  });

  it('says in --help how to retry', async () => {
    const out = await cli(['use', '--help']);
    expect(out.stdout.replace(/\s+/g, ' ')).toContain('not a name');
  });

  it('never picks between two items', async () => {
    const out = await cli(['use', 'AA batteries', '--json'], { 'GET /inventory': { items: twoRows, total: 2 } });
    expect(out.code).toBe(2);
    expect(out.json().error).toMatchObject({ code: 'AMBIGUOUS', candidates: [{ id: PRODUCT }, { id: OTHER }] });
  });

  it('never picks between two lots', async () => {
    const product = { id: PRODUCT, name: 'AA batteries', unit: 'each', totalQuantity: 12, lots: [lot, { ...lot, id: OTHER }] };
    const out = await cli(['use', 'AA batteries', '--json'], { [`GET /products/${PRODUCT}`]: product });
    expect(out.code).toBe(2);
    expect(out.json().error.candidates).toHaveLength(2);
  });

  it('offers the choice in a terminal', async () => {
    const answer = vi.spyOn(terminal, 'question').mockResolvedValue('1');
    const tty = [process.stdin.isTTY, process.stderr.isTTY] as const;
    process.stdin.isTTY = process.stderr.isTTY = true;
    try {
      const out = await cli(['use', 'AA batteries'], { ...use, 'GET /inventory': { items: twoRows, total: 2 } });
      expect(out.code).toBe(0);
      expect(answer).toHaveBeenCalledOnce();
    } finally {
      [process.stdin.isTTY, process.stderr.isTTY] = tty;
      answer.mockRestore();
    }
  });

  it('exits 3 when not signed in', async () => {
    expect((await cli(['use', 'AA batteries'], {}, { signedIn: false })).code).toBe(3);
  });

  it('exits 4 when a rule refuses', async () => {
    const out = await cli(['use', 'AA batteries', '--quantity', '99', '--json'], { 'POST /movements/use': refusal('NOT_ENOUGH_STOCK') });
    expect(out.code).toBe(4);
    expect(out.json().error.code).toBe('NOT_ENOUGH_STOCK');
  });

  it('answers a mistyped line in JSON too', async () => {
    const argv = process.argv;
    process.argv = [...argv, '--json'];
    try {
      const out = await cli(['use', '--json']);
      expect(out.code).toBe(2);
      expect(out.json()).toMatchObject({ ok: false, error: { code: 'USAGE' } });
    } finally {
      process.argv = argv;
    }
  });
});
