// Undo (`POST /api/movements/:id/undo`) on real PostgreSQL, as an ordinary
// role. Multi-organization mode.
import type { NestFastifyApplication } from '@nestjs/platform-fastify';

process.env.TENANCY_MODE = 'multi';

import { createApp } from '../../src/main';
import { call as request, createHouseholds, data, type Households, type Method } from '../places/households';
import { balances, post } from './ledger';

let app: NestFastifyApplication;
let households: Households;
let home: string;
let other: string;
let property: string;
let pantry: string;
let attic: string;

interface Lot {
  id: string;
  quantity: number;
  placeId: string | null;
  expiresOn: string | null;
}
interface Movement {
  id: string;
  kind: string;
  quantity: number;
  occurredAt: string;
  undoesId: string | null;
  undoneById: string | null;
  undoable: boolean;
  lines: Array<{
    lotId: string | null;
    assetId: string | null;
    delta: number;
    fromPlace: { id: string } | null;
    toPlace: { id: string } | null;
    balanceAfter: number;
  }>;
}
interface Done {
  movement: Movement;
  lots: Lot[];
  total: number | null;
}

const call = (token: string, method: Method, url: string, payload?: object) => request(app, token, method, url, payload);
const made = async <T = { id: string }>(url: string, payload: object): Promise<T> => {
  const res = await call(home, 'POST', url, payload);
  expect([url, res.statusCode]).toEqual([url, 201]);
  return data<T>(res);
};
const run = async (command: string, payload: object = {}, key?: string): Promise<Done> => {
  const res = await post(app, home, command, payload, key);
  expect([command, res.statusCode, res.statusCode === 201 ? '' : res.body]).toEqual([command, 201, '']);
  return data<Done>(res);
};
const undo = (done: Done, key?: string) => run(`${done.movement.id}/undo`, {}, key);
const refused = async (done: Done) => {
  const res = await post(app, home, `${done.movement.id}/undo`, {});
  expect(res.statusCode).toBe(409);
  return res.json() as { code: string; message: string; details?: { needed: number; available: number; laterMovementIds: string[] } };
};
const place = async (name: string) => (await made('/places', { propertyId: property, parentId: null, name, kind: 'room' })).id;
const product = async () => (await made('/products', { name: 'Invented bulb' })).id;
const receive = (productId: string, quantity: number, extra: object = {}) => run('receive', { productId, quantity, ...extra });
/** What is held now: lot id, quantity, place. */
const held = async (productId: string) =>
  data<{ lots: Lot[] }>(await call(home, 'GET', `/products/${productId}`))
    .lots.filter((lot) => lot.quantity > 0)
    .map((lot) => [lot.id, lot.quantity, lot.placeId]);
const assetNow = async (id: string) => data<{ placeId: string | null; archivedAt: string | null }>(await call(home, 'GET', `/assets/${id}`));

beforeAll(async () => {
  app = await createApp();
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  households = await createHouseholds(app);
  ({ home, other } = households);
  property = (await made('/properties', { name: 'Hillside house', kind: 'home' })).id;
  pantry = await place('Pantry');
  attic = await place('Attic');
});

afterAll(async () => {
  // Every undo in this suite left the ledger and the balances equal.
  if (households) {
    const rows = await balances(app, households.orgIds[0]);
    expect(rows.filter((row) => row.history !== row.quantity || row.last !== row.quantity)).toEqual([]);
  }
  await households?.remove();
  await app?.close();
});

describe('undo', () => {
  it('reverses a receive, a use, a dispose and an adjustment, and links the two', async () => {
    const item = await product();
    const received = await receive(item, 4, { placeId: pantry });
    const lotId = received.lots[0]!.id;

    for (const [command, payload, quantity] of [
      ['use', { lotId, quantity: 2 }, 2],
      ['dispose', { lotId, reason: 'Broken' }, 4],
      ['adjust', { lotId, countedQuantity: 7 }, 4],
      ['adjust', { lotId, countedQuantity: 1 }, 4],
      ['adjust', { lotId, countedQuantity: 4 }, 4],
    ] as const) {
      const done = await run(command, payload);
      const back = await undo(done);
      expect(back.movement).toMatchObject({ kind: command, quantity, undoesId: done.movement.id, undoneById: null, undoable: false });
      expect(back.movement.lines).toMatchObject([{ lotId, delta: -done.movement.lines[0]!.delta || 0, balanceAfter: 4 }]);
      expect(back).toMatchObject({ total: 4, lots: [{ id: lotId, quantity: 4, placeId: pantry }] });
    }

    const back = await undo(received);
    expect(back).toMatchObject({ total: 0, movement: { kind: 'receive', quantity: 4, lines: [{ delta: -4, balanceAfter: 0, toPlace: null }] } });
    expect(back.movement.lines[0]!.fromPlace!.id).toBe(pantry);
    const page = data<{ items: Movement[] }>(await call(home, 'GET', `/movements?productId=${item}&pageSize=100`)).items;
    const original = page.find((row) => row.id === received.movement.id)!;
    expect(original).toMatchObject({ undoneById: back.movement.id, undoable: false });
    expect(page.filter((row) => row.undoable)).toEqual([]);
  });

  it('takes a move back, whole, split or joined', async () => {
    const item = await product();
    const lotId = (await receive(item, 10, { placeId: pantry })).lots[0]!.id;

    const whole = await run('move', { lotId, toPlaceId: attic });
    const returned = await undo(whole);
    expect(returned.movement).toMatchObject({ kind: 'move', quantity: 10, lines: [{ delta: 0, balanceAfter: 10 }] });
    expect([returned.movement.lines[0]!.fromPlace!.id, returned.movement.lines[0]!.toPlace!.id]).toEqual([attic, pantry]);
    expect(await held(item)).toEqual([[lotId, 10, pantry]]);

    const split = await run('move', { lotId, quantity: 4, toPlaceId: attic });
    const unsplit = await undo(split);
    expect(unsplit.movement).toMatchObject({ kind: 'move', quantity: 4 });
    expect(unsplit.movement.lines.map((line) => [line.delta, line.balanceAfter])).toEqual([
      [-4, 0],
      [4, 10],
    ]);
    expect(await held(item)).toEqual([[lotId, 10, pantry]]);

    const there = (await receive(item, 1, { placeId: attic })).lots[0]!.id;
    const joined = await run('move', { lotId, toPlaceId: attic });
    await undo(joined);
    expect(await held(item)).toEqual([
      [lotId, 10, pantry],
      [there, 1, attic],
    ]);
  });

  it('returns what moved to a new lot when the one it came from has gone elsewhere', async () => {
    const item = await product();
    const cellar = await place('Cellar');
    const lotId = (await receive(item, 5, { placeId: pantry, expiresOn: '2028-01-01' })).lots[0]!.id;
    const split = await run('move', { lotId, quantity: 2, toPlaceId: attic });
    await run('move', { lotId, toPlaceId: cellar });
    const back = await undo(split);
    const fresh = back.lots.find((lot) => lot.placeId === pantry)!;
    expect(fresh).toMatchObject({ quantity: 2, expiresOn: '2028-01-01' });
    expect(fresh.id).not.toBe(lotId);
    expect((await held(item)).map((row) => row.slice(1))).toEqual([
      [3, cellar],
      [2, pantry],
    ]);
  });

  it('takes a move of everything back as it was', async () => {
    const from = await place('Closet');
    const to = await place('Garage');
    const item = await product();
    const first = (await receive(item, 3, { placeId: from })).lots[0]!.id;
    const second = (await receive(item, 2, { placeId: from })).lots[0]!.id;
    const there = (await receive(item, 1, { placeId: to, expiresOn: '2029-01-01' })).lots[0]!.id;
    const other = await product();
    const joins = (await receive(other, 6, { placeId: to })).lots[0]!.id;
    const joining = (await receive(other, 4, { placeId: from })).lots[0]!.id;
    const drill = await made('/assets', { productId: await product(), placeId: from });

    const all = await run('move-all', { fromPlaceId: from, toPlaceId: to });
    const back = await undo(all);
    expect(back).toMatchObject({ total: null, movement: { kind: 'move', quantity: 10 } });
    expect(await held(item)).toEqual([
      [first, 3, from],
      [second, 2, from],
      [there, 1, to],
    ]);
    expect(await held(other)).toEqual([
      [joins, 6, to],
      [joining, 4, from],
    ]);
    expect((await assetNow(drill.id)).placeId).toBe(from);
  });

  it('brings a thing back, from a move and from a disposal', async () => {
    const drill = await made('/assets', { productId: await product(), placeId: pantry });
    const moved = await run('move', { assetId: drill.id, toPlaceId: attic });
    const back = await undo(moved);
    expect(back).toMatchObject({ total: null, lots: [], movement: { kind: 'move', lines: [{ assetId: drill.id, delta: 0, balanceAfter: 1 }] } });
    expect((await assetNow(drill.id)).placeId).toBe(pantry);

    const gone = await run('dispose', { assetId: drill.id, reason: 'Given away' });
    const restored = await undo(gone);
    expect(restored.movement).toMatchObject({ kind: 'dispose', quantity: 1, lines: [{ delta: 1, balanceAfter: 1, fromPlace: null }] });
    expect(restored.movement.lines[0]!.toPlace!.id).toBe(pantry);
    expect(await assetNow(drill.id)).toMatchObject({ placeId: pantry, archivedAt: null });

    const unplaced = await made('/assets', { productId: await product() });
    await undo(await run('move', { assetId: unplaced.id, toPlaceId: attic }));
    expect((await assetNow(unplaced.id)).placeId).toBeNull();

    const again = await run('move', { assetId: drill.id, toPlaceId: attic });
    await run('dispose', { assetId: drill.id, reason: 'Broken' });
    expect(await refused(again)).toMatchObject({
      code: 'UNDO_NOT_POSSIBLE',
      message: expect.stringMatching(/^This was got rid of on [A-Z][a-z]{2} \d+\.$/),
      details: { needed: 1, available: 0 },
    });
  });

  it('refuses a second undo, also two at once, and an undo of an undo', async () => {
    const item = await product();
    const lotId = (await receive(item, 8)).lots[0]!.id;
    const used = await run('use', { lotId, quantity: 2 });
    const back = await undo(used, `undo-${lotId}`);
    expect(await refused(used)).toMatchObject({ code: 'ALREADY_UNDONE' });
    expect(await refused(back)).toMatchObject({ code: 'UNDO_IS_FINAL' });
    // The same key answers the same again.
    expect(await undo(used, `undo-${lotId}`)).toEqual(back);

    const more = await run('use', { lotId, quantity: 2 });
    const both = await Promise.all([1, 2].map(() => post(app, home, `${more.movement.id}/undo`, {})));
    expect(both.map((res) => res.statusCode).sort()).toEqual([201, 409]);
    expect(both.find((res) => res.statusCode === 409)!.json()).toMatchObject({ code: 'ALREADY_UNDONE' });
    expect((await held(item))[0]![1]).toBe(8);
  });

  it('says why, when what was added or moved has been used since', async () => {
    const item = await product();
    const received = await receive(item, 4, { placeId: pantry });
    const lotId = received.lots[0]!.id;
    const used = await run('use', { lotId, quantity: 2 });
    const why = await refused(received);
    expect(why).toMatchObject({ code: 'UNDO_NOT_POSSIBLE', details: { needed: 4, available: 2, laterMovementIds: [used.movement.id] } });
    expect(why.message).toMatch(/^2 of these were used on [A-Z][a-z]{2} \d+\.$/);

    const moved = await run('move', { lotId, toPlaceId: attic });
    const one = await run('use', { lotId, quantity: 1 });
    expect(await refused(moved)).toMatchObject({
      message: expect.stringMatching(/^1 of these was used on /),
      details: { needed: 2, available: 1, laterMovementIds: [one.movement.id] },
    });
    // Once the later use is undone, the move can be too.
    await undo(one);
    await undo(moved);
    expect(await held(item)).toEqual([[lotId, 2, pantry]]);

    const split = await run('move', { lotId, quantity: 1, toPlaceId: attic });
    await run('use', { lotId: split.lots.find((lot) => lot.placeId === attic)!.id, quantity: 1 });
    expect(await refused(split)).toMatchObject({ details: { needed: 1, available: 0 } });
    expect(await held(item)).toEqual([[lotId, 1, pantry]]);
  });

  it('still puts back into a lot whose place was deleted, and refuses a move back into one', async () => {
    const shed = await place('Shed');
    const item = await product();
    const lotId = (await receive(item, 2, { placeId: shed })).lots[0]!.id;
    const used = await run('use', { lotId, quantity: 2 });
    expect((await call(home, 'DELETE', `/places/${shed}`)).statusCode).toBeLessThan(300);
    expect((await undo(used)).lots).toMatchObject([{ id: lotId, quantity: 2, placeId: null }]);

    const porch = await place('Porch');
    const drill = await made('/assets', { productId: item, placeId: porch });
    const moved = await run('move', { assetId: drill.id, toPlaceId: attic });
    expect((await call(home, 'DELETE', `/places/${porch}`)).statusCode).toBeLessThan(300);
    expect(await refused(moved)).toMatchObject({ code: 'UNDO_NOT_POSSIBLE', message: 'The place this came from has been deleted.' });
  });

  it('answers another household with 404, and changes nothing', async () => {
    const item = await product();
    const received = await receive(item, 2, { placeId: pantry });
    expect((await post(app, other, `${received.movement.id}/undo`, {})).statusCode).toBe(404);
    expect((await post(app, home, '00000000-0000-4000-8000-000000000000/undo', {})).statusCode).toBe(404);
    expect(await held(item)).toEqual([[received.lots[0]!.id, 2, pantry]]);
  });
});
