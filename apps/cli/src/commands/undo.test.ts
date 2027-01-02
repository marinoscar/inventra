import { describe, expect, it } from 'vitest';

import { cli, MOVEMENT, movement, refusal } from './harness.test-support.js';

const route = `POST /movements/${MOVEMENT}/undo`;

describe('undo', () => {
  it('takes a change back, with a key', async () => {
    const out = await cli(['undo', MOVEMENT, '--key', 'u1'], { [route]: movement() });
    expect(out.stdout).toBe('Undone. Now 4.\n');
    expect(out.calls.at(-1)?.key).toBe('u1');
  });

  it('prints JSON', async () => {
    const out = await cli(['undo', MOVEMENT, '--json'], { [route]: movement() });
    expect(out.json()).toMatchObject({ ok: true, command: 'undo', undid: MOVEMENT });
  });

  it('exits 3 when not signed in, 4 when refused', async () => {
    expect((await cli(['undo', MOVEMENT], {}, { signedIn: false })).code).toBe(3);
    expect((await cli(['undo', MOVEMENT], { [route]: refusal('MOVEMENT_ALREADY_UNDONE') })).code).toBe(4);
  });
});
