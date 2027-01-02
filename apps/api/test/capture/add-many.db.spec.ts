// Two hundred things added in one press (#120), on real PostgreSQL through the
// routes. Apart from `groups.db.spec.ts` because these are the longest tests of
// a capture, and a file runs on one worker. Every record is invented.
import { CaptureResults } from '../../src/domain/capture/capture.results';
import type { NewProposal } from '../../src/domain/capture/capture.schemas';
import { place, property, system, world } from '../evidence/harness';
import { batch, type Capture } from './batch';

const w = world();
const { org, read, start, post, ok, accept, inventory, clear } = batch(w, 36);

/** A capture of 25 photos with 200 things, handed over group by group. */
async function full(change: (name: string, index: number) => NewProposal = (name) => ({ name })): Promise<Capture> {
  const capture = await start(25);
  const results = w.app.get(CaptureResults, { strict: false });
  for (const [g, group] of capture.groups.entries()) {
    const photoId = group.photoIds[0]!;
    const found = Array.from({ length: 40 }, (_, i) => ({ photoId, ...change(`Thing ${capture.id.slice(0, 4)} ${1000 + g * 40 + i}`, g * 40 + i) }));
    expect(await results.ready(org(), capture.id, found, { model: 'gpt-6-luna', costUsd: 0.001 }, null, group.id)).toBeTruthy();
  }
  return read(capture.id);
}

describe('add many', () => {
  it('adds 200 at once within the transaction’s limit, and one undo reverses the whole press', async () => {
    const view = await full();
    expect([view.proposals.length, view.notShown, view.costUsd]).toEqual([200, 0, 0.005]);
    const before = await inventory();
    const ids = view.proposals.map((each) => each.id);
    let started = Date.now();
    const done = await ok<{ accept: { id: string; items: unknown[] }; capture: Capture }>(accept(view.id, ids));
    const accepting = Date.now() - started;
    expect(done.accept.items).toHaveLength(200);
    expect(done.capture.status).toBe('done');
    started = Date.now();
    const undone = await ok(post(`/captures/${view.id}/accepts/${done.accept.id}/undo`));
    const undoing = Date.now() - started;
    process.stdout.write(`200 items: accepted in ${accepting} ms, undone in ${undoing} ms\n`);
    expect([accepting < 60_000, undoing < 60_000]).toEqual([true, true]);
    expect(undone.status).toBe('ready');
    expect(undone.proposals.every((each) => each.status === 'ready')).toBe(true);
    const after = await inventory();
    const active = await system(w).runAsSystem('migration-tooling', (tx) => tx.product.count({ where: { orgId: org(), archivedAt: null, name: { startsWith: `Thing ${view.id.slice(0, 4)}` } } }));
    expect([active, after.lots >= before.lots]).toEqual([0, true]);
    await clear(view.id);
  }, 180_000);

  it('adds none when one cannot be added, and names it', async () => {
    const view = await full((name, index) => (index === 120 ? { name, trackAs: 'asset', quantity: 41 } : { name }));
    const before = await inventory();
    const bad = view.proposals[120]!;
    const res = await accept(view.id, view.proposals.map((each) => each.id));
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: 'CAPTURE_ASSET_QUANTITY', details: { proposalId: bad.id } });
    expect(await inventory()).toEqual(before);
    expect((await read(view.id)).proposals.every((each) => each.status === 'ready')).toBe(true);
    // A refusal from below the context names it too.
    const gone = await place(w, await property(w));
    await ok(w.app.inject({ method: 'PATCH', url: `/api/proposals/${bad.id}`, headers: { authorization: `Bearer ${w.home}` }, payload: { placeId: gone, quantity: 1 } }));
    await ok(post(`/places/${gone}/archive`));
    const refused = await accept(view.id, [view.proposals[0]!.id, bad.id]);
    expect(refused.statusCode).toBeGreaterThanOrEqual(400);
    expect(refused.json()).toMatchObject({ details: { proposalId: bad.id } });
    expect(await inventory()).toEqual(before);
    await clear(view.id);
  }, 180_000);

  it('shows at most 200 and says how many more there were', async () => {
    const capture = await start(36);
    const results = w.app.get(CaptureResults, { strict: false });
    for (const [g, group] of capture.groups.entries()) {
      const found = Array.from({ length: 30 }, (_, i) => ({ name: `Over ${2000 + g * 30 + i}` }));
      await results.ready(org(), capture.id, found, {}, null, group.id);
    }
    const view = await read(capture.id);
    expect([view.proposals.length, view.notShown, view.status]).toEqual([200, 40, 'ready']);
    await clear(capture.id);
  }, 120_000);
});
