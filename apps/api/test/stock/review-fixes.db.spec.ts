// What the review of the ledger epic found (#87), on real PostgreSQL as an
// ordinary role. Multi-organization mode.
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { buildDatabaseUrl } from '@marinoscar/platform-api/core';
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';

process.env.TENANCY_MODE = 'multi';

import { createApp } from '../../src/main';
import { PrismaService } from '../../src/prisma/prisma.service';
import { call as request, createHouseholds, data, type Households, type Method } from '../places/households';
import { balances, post } from './ledger';

let app: NestFastifyApplication;
let households: Households;
let home: string;
let property: string;

interface Lot {
  id: string;
  quantity: number;
  placeId: string | null;
  expiresOn: string | null;
  updatedAt: string;
}
interface Done {
  movement: { id: string; quantity: number; lines: unknown[] };
  lots: Lot[];
}

const call = (method: Method, url: string, payload?: object) => request(app, home, method, url, payload);
const code = (res: { json: () => unknown }): string => (res.json() as { code: string }).code;
const answer = (res: { statusCode: number; json: () => unknown }) => [res.statusCode, code(res)];
const made = async <T = { id: string }>(url: string, payload: object): Promise<T> => {
  const res = await call('POST', url, payload);
  expect([url, res.statusCode]).toEqual([url, 201]);
  return data<T>(res);
};
const run = async (command: string, payload: object = {}): Promise<Done> => {
  const res = await post(app, home, command, payload);
  expect([command, res.statusCode, res.statusCode === 201 ? '' : res.body]).toEqual([command, 201, '']);
  return data<Done>(res);
};
const undo = (done: Done) => post(app, home, `${done.movement.id}/undo`, {});
const place = async (name: string) => (await made('/places', { propertyId: property, parentId: null, name: `${name} ${randomUUID()}`, kind: 'room' })).id;
const product = async () => (await made('/products', { name: 'Invented bulb' })).id;
const receive = async (productId: string, quantity: number, extra: object = {}) =>
  (await run('receive', { productId, quantity, ...extra })).lots[0]!.id;
const detail = async (id: string) => data<{ totalQuantity: number; lots: Lot[] }>(await call('GET', `/products/${id}`));
const asset = async (placeId: string) => (await made('/assets', { productId: await product(), placeId })).id;
const archiveProduct = (id: string) => call('POST', `/products/${id}/archive`);

/** Writes `count` more lots like this one, each with its own line in the movement that received it: a thousand commands take too long. */
async function copyLot(lotId: string, count: number): Promise<void> {
  await app.get(PrismaService).runInOrg(households.orgIds[0], async (tx) => {
    const lot = await tx.stockLot.findUniqueOrThrow({ where: { id: lotId } });
    const line = await tx.movementLine.findFirstOrThrow({ where: { lotId } });
    const ids = Array.from({ length: count }, () => randomUUID());
    await tx.stockLot.createMany({ data: ids.map((id) => ({ ...lot, id })) });
    await tx.movementLine.createMany({ data: ids.map((id, n) => ({ ...line, id: randomUUID(), lotId: id, position: line.position + n + 1 })) });
  });
}

beforeAll(async () => {
  app = await createApp();
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  households = await createHouseholds(app);
  ({ home } = households);
  property = (await made('/properties', { name: 'Hillside house', kind: 'home' })).id;
});

afterAll(async () => {
  if (households) {
    const rows = await balances(app, households.orgIds[0]);
    expect(rows.filter((row) => row.history !== row.quantity)).toEqual([]);
  }
  await households?.remove();
  await app?.close();
});

describe('a large move-all', () => {
  it('moves a thousand lots, and takes them back', async () => {
    const from = await place('Store');
    const to = await place('Barn');
    const item = await product();
    // Equal lots, so each after the first joins it: the most work per lot.
    await copyLot(await receive(item, 1, { placeId: from }), 999);

    const all = await run('move-all', { fromPlaceId: from, toPlaceId: to });
    expect(all.movement.quantity).toBe(1000);
    const back = await undo(all);
    expect([back.statusCode, back.statusCode === 201 ? '' : back.body]).toEqual([201, '']);
    const { lots } = await detail(item);
    expect(lots.filter((lot) => lot.quantity === 1 && lot.placeId === from)).toHaveLength(1000);
  }, 300_000);

  it('refuses more than it can finish, and moves nothing', async () => {
    const from = await place('Depot');
    const to = await place('Loft');
    const item = await product();
    const orgId = households.orgIds[0];
    const inOurs = app.get(PrismaService);
    await inOurs.runInOrg(orgId, (tx) =>
      tx.stockLot.createMany({ data: Array.from({ length: 2001 }, () => ({ orgId, productId: item, placeId: from, quantity: 1 })) }),
    );
    try {
      const res = await post(app, home, 'move-all', { fromPlaceId: from, toPlaceId: to });
      expect([res.statusCode, res.json()]).toMatchObject([409, { code: 'TOO_MUCH_TO_MOVE', details: { limit: 2000 } }]);
    } finally {
      // These have no history, so they can go.
      await inOurs.runInOrg(orgId, (tx) => tx.stockLot.deleteMany({ where: { productId: item } }));
    }
  }, 120_000);
});

describe('what is archived or disposed of', () => {
  it('does not move a thing that was got rid of, or an archived one', async () => {
    const [pantry, attic] = [await place('Pantry'), await place('Attic')];
    const drill = await asset(pantry);
    await run('dispose', { assetId: drill, reason: 'Broken' });
    expect(answer(await post(app, home, 'move', { assetId: drill, toPlaceId: attic }))).toEqual([409, 'ASSET_DISPOSED']);

    const saw = await asset(pantry);
    expect((await call('POST', `/assets/${saw}/archive`)).statusCode).toBe(200);
    expect(answer(await post(app, home, 'move', { assetId: saw, toPlaceId: attic }))).toEqual([409, 'ASSET_ARCHIVED']);
  });

  it('brings a disposed thing back only by undoing the disposal', async () => {
    const pantry = await place('Pantry');
    const drill = await asset(pantry);
    const gone = await run('dispose', { assetId: drill, reason: 'Given away' });
    const refused = await call('POST', `/assets/${drill}/restore`);
    expect(answer(refused)).toEqual([409, 'ASSET_DISPOSED']);
    expect((refused.json() as { message: string }).message).toMatch(/Undo in its history/);
    expect((await undo(gone)).statusCode).toBe(201);
    // Once undone, archiving and restoring work as for any asset.
    expect((await call('POST', `/assets/${drill}/archive`)).statusCode).toBe(200);
    expect((await call('POST', `/assets/${drill}/restore`)).statusCode).toBe(200);
  });

  it('takes no stock back onto an archived product', async () => {
    const item = await product();
    const lotId = await receive(item, 3);
    const used = await run('use', { lotId, quantity: 1 });
    const disposed = await run('dispose', { lotId, reason: 'Broken' });
    expect((await archiveProduct(item)).statusCode).toBe(200);

    expect(answer(await undo(used))).toEqual([409, 'PRODUCT_ARCHIVED']);
    expect(answer(await undo(disposed))).toEqual([409, 'PRODUCT_ARCHIVED']);
    expect(answer(await post(app, home, 'adjust', { lotId, countedQuantity: 2 }))).toEqual([409, 'PRODUCT_ARCHIVED']);
    expect((await detail(item)).totalQuantity).toBe(0);
    // Saying there is still nothing adds nothing.
    await run('adjust', { lotId, countedQuantity: 0 });
  });

  it('still counts down, and moves, what an archived product kept', async () => {
    const item = await product();
    const [pantry, attic] = [await place('Pantry'), await place('Attic')];
    const lotId = await receive(item, 5, { placeId: pantry });
    const moved = await run('move', { lotId, quantity: 2, toPlaceId: attic });
    expect((await call('POST', `/products/${item}/archive?keepStock=true`)).statusCode).toBe(200);
    expect((await undo(moved)).statusCode).toBe(201);
    await run('adjust', { lotId, countedQuantity: 4 });
  });

  it('does not undo a move into an archived place', async () => {
    const [shed, attic] = [await place('Shed'), await place('Attic')];
    const item = await product();
    const lotId = await receive(item, 4, { placeId: shed });
    const drill = await asset(shed);
    const split = await run('move', { lotId, quantity: 1, toPlaceId: attic });
    const whole = await run('move', { lotId, toPlaceId: attic });
    const thing = await run('move', { assetId: drill, toPlaceId: attic });
    expect((await call('POST', `/places/${shed}/archive`)).statusCode).toBe(200);

    for (const done of [thing, whole, split]) expect(answer(await undo(done))).toEqual([409, 'PLACE_ARCHIVED']);
    expect((await detail(item)).lots.every((lot) => lot.quantity === 0 || lot.placeId === attic)).toBe(true);
  });
});

describe('a lot that changed in between', () => {
  it('is not joined again by an undo when its date or state differs', async () => {
    const item = await product();
    const [pantry, attic] = [await place('Pantry'), await place('Attic')];
    const lotId = await receive(item, 5, { placeId: pantry, expiresOn: '2028-01-01' });
    const split = await run('move', { lotId, quantity: 2, toPlaceId: attic });
    const source = (await detail(item)).lots.find((lot) => lot.id === lotId)!;
    expect((await call('PATCH', `/lots/${lotId}`, { updatedAt: source.updatedAt, expiresOn: '2029-06-01' })).statusCode).toBe(200);

    expect((await undo(split)).statusCode).toBe(201);
    const held = (await detail(item)).lots.filter((lot) => lot.quantity > 0);
    expect(held.map((lot) => [lot.quantity, lot.placeId, lot.expiresOn])).toEqual([
      [3, pantry, '2029-06-01'],
      [2, pantry, '2028-01-01'],
    ]);
  });

  it('is not counted under the lock of a place it has left', async () => {
    const item = await product();
    const [pantry, attic] = [await place('Pantry'), await place('Attic')];
    const lotId = await receive(item, 5, { placeId: pantry });
    const client = new Client({ connectionString: process.env.DATABASE_URL || buildDatabaseUrl(process.env) });
    await client.connect();
    try {
      // Holds the lot's row, with a new place not yet committed, while the count waits for it.
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.rls_bypass', 'on', true)");
      await client.query('UPDATE stock_lots SET place_id = $1 WHERE id = $2', [attic, lotId]);
      const counting = post(app, home, 'adjust', { lotId, countedQuantity: 4 }).then((res) => res);
      await new Promise((resolve) => setTimeout(resolve, 500));
      await client.query('COMMIT');
      expect((await counting).statusCode).toBe(409);
    } finally {
      await client.end();
    }
    await run('adjust', { lotId, countedQuantity: 4 });
  });
});
