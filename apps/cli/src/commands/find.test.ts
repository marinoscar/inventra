import { describe, expect, it } from 'vitest';

import { cli, refusal, twoRows } from './harness.test-support.js';

describe('find', () => {
  it('lists what was found, in a property', async () => {
    const out = await cli(['find', 'AA', 'batteries', '--property', 'lake cabin']);
    expect(out.code).toBe(0);
    expect(out.stdout).toContain('Lake cabin/Utility room/Drawer 2 (6)');
    expect(out.calls.map((call) => call.route)).toEqual(['GET /properties', 'GET /search']);
  });

  it('prints one JSON object', async () => {
    const out = await cli(['find', 'aa', '--json']);
    expect(out.json()).toMatchObject({ ok: true, command: 'find', total: 1, items: [{ name: 'AA batteries', quantity: 6 }] });
  });

  it('lists both when two match', async () => {
    const out = await cli(['find', 'aa', '--json'], { 'GET /search': { items: twoRows, total: 2 } });
    expect(out.code).toBe(0);
    expect(out.json().items).toHaveLength(2);
  });

  it('exits 2 when nothing matches', async () => {
    const out = await cli(['find', 'zz', '--json'], { 'GET /search': { items: [], total: 0 } });
    expect(out.code).toBe(2);
    expect(out.json()).toMatchObject({ ok: false, error: { code: 'NOT_FOUND', exitCode: 2 } });
  });

  it('exits 3 when not signed in', async () => {
    const out = await cli(['find', 'aa', '--json'], {}, { signedIn: false });
    expect(out.code).toBe(3);
    expect(out.json().error.code).toBe('NOT_SIGNED_IN');
    expect(out.calls).toEqual([]);
  });

  it('exits 4 when refused', async () => {
    const out = await cli(['find', 'aa'], { 'GET /search': refusal('FORBIDDEN', 403) });
    expect(out.code).toBe(4);
    expect(out.stdout).toBe('');
    expect(out.stderr).toContain('Refused: FORBIDDEN');
  });
});
