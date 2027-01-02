import { describe, expect, it } from 'vitest';

import { CABIN, cli, OTHER, refusal } from './harness.test-support.js';

describe('places', () => {
  it('prints the tree, each place under its parent', async () => {
    const out = await cli(['places']);
    expect(out.code).toBe(0);
    expect(out.stdout).toBe('Lake cabin\n  Utility room (1)\n    Drawer 2 (1)\n');
  });

  it('prints JSON', async () => {
    const out = await cli(['places', '--json']);
    expect(out.json()).toMatchObject({ ok: true, command: 'places', properties: [{ id: CABIN, places: [{ name: 'Utility room' }, { name: 'Drawer 2' }] }] });
  });

  it('stops when two properties have the name', async () => {
    const out = await cli(['places', '--property', 'Lake cabin'], {
      'GET /properties': { items: [{ id: CABIN, name: 'Lake cabin' }, { id: OTHER, name: 'Lake cabin' }], total: 2 },
    });
    expect(out.code).toBe(2);
    expect(out.stderr).toContain(OTHER);
  });

  it('exits 3 when not signed in, and 4 when refused', async () => {
    expect((await cli(['places'], {}, { signedIn: false })).code).toBe(3);
    expect((await cli(['places', '--json'], { 'GET /properties': refusal('FORBIDDEN', 403) })).code).toBe(4);
  });
});
