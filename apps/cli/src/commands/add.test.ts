import { describe, expect, it } from 'vitest';

import { cli, DRAWER, movement, OTHER, PRODUCT, refusal, twoRows } from './harness.test-support.js';

const receive = { 'POST /movements/receive': movement({ total: 14 }) };

describe('add', () => {
  it('adds to the item of that name, in a place given by path, with the key', async () => {
    const out = await cli(['add', 'aa batteries', '--quantity', '8', '--place', 'Utility room/Drawer 2', '--key', 'k1'], receive);
    expect(out.code).toBe(0);
    expect(out.stdout).toContain('inventra undo');
    expect(out.calls.at(-1)).toEqual({ route: 'POST /movements/receive', body: { productId: PRODUCT, quantity: 8, placeId: DRAWER }, key: 'k1' });
  });

  it('makes a new item for a new name, and prints JSON', async () => {
    const out = await cli(['add', 'Fuse', '--json'], { ...receive, 'GET /inventory': { items: [], total: 0 }, 'POST /products': { id: OTHER } });
    expect(out.json()).toMatchObject({ ok: true, command: 'add', item: { productId: OTHER, created: true }, added: 1, total: 14 });
    expect(out.calls.at(-1)?.key).toMatch(/-/);
  });

  it('changes nothing when two items have the name', async () => {
    const out = await cli(['add', 'AA batteries', '--json'], { 'GET /inventory': { items: twoRows, total: 2 } });
    expect(out.code).toBe(2);
    expect(out.json().error.candidates.map((c: { id: string }) => c.id)).toEqual([PRODUCT, OTHER]);
    expect(out.calls.every((call) => call.route.startsWith('GET'))).toBe(true);
  });

  const none = { items: [], total: 0 };
  const listed = { items: [{ id: OTHER, name: 'Drill' }], total: 1 };
  const posts = (out: Awaited<ReturnType<typeof cli>>) => out.calls.filter((call) => call.route.startsWith('POST'));

  it('refuses the name of an archived product', async () => {
    const out = await cli(['add', 'drill', '--json'], { ...receive, 'GET /inventory': none, 'GET /products?archived=true': listed, 'POST /products': { id: OTHER } });
    expect(out.code).toBe(4);
    expect(out.json().error.code).toBe('PRODUCT_ARCHIVED');
    expect(posts(out)).toEqual([]);
  });

  it('makes no second product when its things have other names', async () => {
    const out = await cli(['add', 'Drill', '--json'], {
      ...receive,
      'GET /inventory': none,
      'GET /products': listed,
      [`GET /products/${OTHER}`]: { id: OTHER, name: 'Drill', assets: [{ id: PRODUCT }] },
      'POST /products': { id: OTHER },
    });
    expect(out.code).toBe(4);
    expect(out.json().error.message).toContain(OTHER);
    expect(posts(out)).toEqual([]);
  });

  it('adds to a product of that name that the inventory does not list', async () => {
    const out = await cli(['add', 'Drill', '--json'], { ...receive, 'GET /inventory': none, 'GET /products': listed, [`GET /products/${OTHER}`]: { id: OTHER, assets: [] } });
    expect(posts(out).map((call) => call.route)).toEqual(['POST /movements/receive']);
  });

  it('exits 3 when not signed in', async () => {
    expect((await cli(['add', 'Fuse', '--json'], {}, { signedIn: false })).code).toBe(3);
  });

  it('exits 4 when refused', async () => {
    const out = await cli(['add', 'AA batteries', '--json'], { 'POST /movements/receive': refusal('PRODUCT_ARCHIVED') });
    expect(out.code).toBe(4);
    expect(out.json().error).toMatchObject({ code: 'PRODUCT_ARCHIVED', exitCode: 4 });
  });

  it('refuses an amount that is not one', async () => {
    const out = await cli(['add', 'Fuse', '--quantity', '0']);
    expect(out.code).toBe(1);
    expect(out.calls).toEqual([]);
  });
});
