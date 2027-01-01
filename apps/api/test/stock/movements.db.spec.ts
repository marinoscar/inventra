// The movement ledger (`/api/movements`) on real PostgreSQL, as an ordinary
// role, so row-level security is in force. Multi-organization mode.
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { OrgOffboardHandler } from '@marinoscar/platform-api/user-data';
import { buildDatabaseUrl } from '@marinoscar/platform-api/core';
import type { Prisma } from '@prisma/client';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from 'pg';

process.env.TENANCY_MODE = 'multi';

import { createApp } from '../../src/main';
import { PrismaSystemService } from '../../src/prisma/prisma-system.service';
import { PrismaService } from '../../src/prisma/prisma.service';
import { call as request, createHouseholds, data, type Households, type Method } from '../places/households';
import { balances, post } from './ledger';

let app: NestFastifyApplication;
let households: Households;
let home: string;
let other: string;
let viewer: string;
let property: string;
let pantry: string;
let attic: string;

interface Place {
  id: string;
  path: string[];
}
interface Lot {
  id: string;
  quantity: number;
  placeId: string | null;
  expiresOn: string | null;
  lastConfirmedAt: string | null;
}
interface Line {
  lotId: string | null;
  assetId: string | null;
  productId: string;
  productName: string;
  delta: number;
  fromPlace: Place | null;
  toPlace: Place | null;
  balanceAfter: number;
}
interface Movement {
  id: string;
  kind: string;
  note: string | null;
  via: string;
  quantity: number;
  actor: { id: string; name: string | null } | null;
  lines: Line[];
  undoesId: string | null;
  undoneById: string | null;
  undoable: boolean;
}
interface Done {
  movement: Movement;
  lots: Lot[];
  total: number | null;
}
interface Page {
  items: Movement[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

const call = (token: string, method: Method, url: string, payload?: object) => request(app, token, method, url, payload);
const code = (res: { json: () => unknown }): string => (res.json() as { code: string }).code;
const made = async <T = { id: string }>(url: string, payload: object, token = home): Promise<T> => {
  const res = await call(token, 'POST', url, payload);
  expect([url, res.statusCode]).toEqual([url, 201]);
  return data<T>(res);
};
const run = async (command: string, payload: object, key?: string): Promise<Done> => {
  const res = await post(app, home, command, payload, key);
  expect([command, res.statusCode, res.statusCode === 201 ? '' : res.body]).toEqual([command, 201, '']);
  return data<Done>(res);
};
const place = async (name: string, parentId: string | null = null, token = home, propertyId = property) =>
  (await made('/places', { propertyId, parentId, name, kind: 'room' }, token)).id;
const product = async (name = 'Invented bulb', token = home) => (await made('/products', { name }, token)).id;
const receive = (productId: string, quantity: number, extra: object = {}) => run('receive', { productId, quantity, ...extra });
const lotsOf = async (productId: string) => data<{ lots: Lot[] }>(await call(home, 'GET', `/products/${productId}`)).lots;
const history = async (query: string, token = home) => data<Page>(await call(token, 'GET', `/movements?${query}`));
const contents = async (placeId: string) =>
  data<Array<{ id: string; contents: { lots: number; assets: number } }>>(await call(home, 'GET', `/properties/${property}/places`)).find(
    (row) => row.id === placeId,
  )!.contents;

beforeAll(async () => {
  app = await createApp();
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  households = await createHouseholds(app);
  ({ home, viewer, other } = households);
  property = (await made('/properties', { name: 'Hillside house', kind: 'home' })).id;
  pantry = await place('Pantry');
  attic = await place('Attic');
});

afterAll(async () => {
  await households?.remove();
  await app?.close();
});

describe('commands', () => {
  it('records receive, use and adjust, each with what it left behind', async () => {
    const item = await product();
    const first = await receive(item, 5, { placeId: pantry, note: 'From the invented shop' });
    const lotId = first.lots[0]!.id;
    expect(first).toMatchObject({ total: 5, lots: [{ quantity: 5, placeId: pantry }] });
    expect(first.movement).toMatchObject({
      kind: 'receive',
      via: 'web',
      note: 'From the invented shop',
      quantity: 5,
      actor: { name: 'owner' },
      undoesId: null,
      undoneById: null,
      undoable: true,
      lines: [{ lotId, assetId: null, productId: item, productName: 'Invented bulb', delta: 5, balanceAfter: 5, fromPlace: null }],
    });
    expect(first.movement.lines[0]!.toPlace).toMatchObject({ id: pantry, path: ['Pantry'], propertyName: 'Hillside house' });

    const used = await run('use', { lotId, quantity: 2 });
    expect(used).toMatchObject({ total: 3, movement: { kind: 'use', quantity: 2, lines: [{ delta: -2, balanceAfter: 3, toPlace: null }] } });
    expect(used.movement.lines[0]!.fromPlace!.id).toBe(pantry);

    const right = await run('adjust', { lotId, countedQuantity: 3 });
    expect(right.movement).toMatchObject({ kind: 'adjust', quantity: 3, lines: [{ delta: 0, balanceAfter: 3 }] });
    expect(right.lots[0]!.lastConfirmedAt).not.toBeNull();
    const less = await run('adjust', { lotId, countedQuantity: 1.5 });
    expect(less).toMatchObject({ total: 1.5, movement: { quantity: 1.5, lines: [{ delta: -1.5, balanceAfter: 1.5 }] } });

    const gone = await run('dispose', { lotId, reason: 'Broken', note: 'in the invented move' });
    expect(gone).toMatchObject({ total: 0, movement: { kind: 'dispose', quantity: 1.5, note: 'Broken: in the invented move' } });
    expect(gone.lots).toMatchObject([{ id: lotId, quantity: 0 }]);

    const page = await history(`productId=${item}&pageSize=3`);
    expect(page).toMatchObject({ total: 5, page: 1, pageSize: 3, totalPages: 2 });
    expect(page.items.map((row) => row.kind)).toEqual(['dispose', 'adjust', 'adjust']);
    expect((await history(`productId=${item}&pageSize=3&page=2`)).items.map((row) => row.kind)).toEqual(['use', 'receive']);
  });

  it('writes a receive for a lot added any other way', async () => {
    const item = await product();
    const lot = await made<Lot>('/lots', { productId: item, quantity: 2, placeId: pantry });
    const added = await made<{ lotId: string; productId: string }>('/inventory/items', { kind: 'stock', name: 'Invented tape', quantity: 4 });
    for (const [productId, lotId, quantity] of [
      [item, lot.id, 2],
      [added.productId, added.lotId, 4],
    ] as const) {
      expect((await history(`productId=${productId}`)).items).toMatchObject([
        { kind: 'receive', via: 'web', quantity, lines: [{ lotId, delta: quantity, balanceAfter: quantity }] },
      ]);
    }
  });

  it('refuses more than there is, and changes nothing', async () => {
    const item = await product();
    const lotId = (await receive(item, 2)).lots[0]!.id;
    for (const [command, payload] of [
      ['use', { lotId, quantity: 3 }],
      ['dispose', { lotId, quantity: 2.001, reason: 'Broken' }],
      ['move', { lotId, quantity: 3, toPlaceId: attic }],
    ] as const) {
      const res = await post(app, home, command, payload);
      expect([res.statusCode, res.json()]).toMatchObject([409, { code: 'NOT_ENOUGH_STOCK', details: { available: 2 } }]);
    }
    expect((await history(`productId=${item}`)).total).toBe(1);
    await run('use', { lotId, quantity: 2 });
    expect(code(await post(app, home, 'move', { lotId, toPlaceId: attic }))).toBe('NOT_ENOUGH_STOCK');
    expect(code(await post(app, home, 'dispose', { lotId, reason: 'Broken' }))).toBe('NOT_ENOUGH_STOCK');
  });

  it('lets two uses at once never go below zero', async () => {
    const item = await product();
    const lotId = (await receive(item, 5)).lots[0]!.id;
    const answers = await Promise.all(Array.from({ length: 8 }, () => post(app, home, 'use', { lotId, quantity: 1 })));
    expect(answers.map((res) => res.statusCode).sort()).toEqual([201, 201, 201, 201, 201, 409, 409, 409]);
    const two = (await receive(item, 3)).lots[0]!.id;
    const both = await Promise.all([post(app, home, 'use', { lotId: two, quantity: 2 }), post(app, home, 'use', { lotId: two, quantity: 2 })]);
    expect(both.map((res) => res.statusCode).sort()).toEqual([201, 409]);
    expect((await lotsOf(item)).map((lot) => lot.quantity)).toEqual([0, 1]);
  });

  it('answers a repeated key with the first result and writes nothing', async () => {
    const item = await product();
    const lotId = (await receive(item, 5)).lots[0]!.id;
    const key = `repeat-${lotId}`;
    const first = await run('use', { lotId, quantity: 2 }, key);
    await run('use', { lotId, quantity: 1 });
    expect(await run('use', { lotId, quantity: 2 }, key)).toEqual(first);
    expect((await lotsOf(item))[0]!.quantity).toBe(2);
    expect((await history(`productId=${item}`)).total).toBe(3);

    const together = `together-${lotId}`;
    const twice = await Promise.all([post(app, home, 'use', { lotId, quantity: 2 }, together), post(app, home, 'use', { lotId, quantity: 2 }, together)]);
    expect(twice.map((res) => res.statusCode)).toEqual([201, 201]);
    expect(data(twice[0]!)).toEqual(data(twice[1]!));
    expect((await lotsOf(item))[0]!.quantity).toBe(0);
  });

  it('refuses a key used for another request, and a command without a key', async () => {
    const item = await product();
    const lotId = (await receive(item, 5)).lots[0]!.id;
    const key = `reused-${lotId}`;
    await run('use', { lotId, quantity: 1 }, key);
    for (const [command, payload] of [
      ['use', { lotId, quantity: 2 }],
      ['adjust', { lotId, countedQuantity: 1 }],
    ] as const) {
      const res = await post(app, home, command, payload, key);
      expect([res.statusCode, code(res)]).toEqual([409, 'IDEMPOTENCY_KEY_REUSED']);
    }
    for (const bad of ['', 'x'.repeat(81)]) {
      const res = await post(app, home, 'use', { lotId, quantity: 1 }, bad);
      expect([res.statusCode, code(res)]).toEqual([400, 'IDEMPOTENCY_KEY_REQUIRED']);
    }
    expect((await call(home, 'POST', '/movements/use', { lotId, quantity: 1 })).statusCode).toBe(400);
    expect((await lotsOf(item))[0]!.quantity).toBe(4);
  });

  it('refuses what it cannot read', async () => {
    const item = await product();
    const lotId = (await receive(item, 5)).lots[0]!.id;
    for (const [command, payload] of [
      ['use', { lotId, quantity: 0 }],
      ['use', { lotId, quantity: 0.0001 }],
      ['adjust', { lotId, countedQuantity: -1 }],
      ['move', { toPlaceId: attic }],
      ['move', { lotId, assetId: lotId, toPlaceId: attic }],
      ['move', { lotId }],
      ['dispose', { lotId }],
      ['dispose', { assetId: lotId, quantity: 2, reason: 'Broken' }],
      ['move-all', { fromPlaceId: attic, toPlaceId: attic }],
      ['receive', { productId: item, quantity: 1, state: 'open' }],
    ] as const) {
      expect([command, payload, (await post(app, home, command, payload)).statusCode]).toEqual([command, payload, 400]);
    }
  });

  it('splits a lot when part of it moves, and joins it again only to an equal one', async () => {
    const item = await product();
    const lotId = (await receive(item, 10, { placeId: pantry, expiresOn: '2028-05-01' })).lots[0]!.id;
    const split = await run('move', { lotId, quantity: 4, toPlaceId: attic });
    const moved = split.lots.find((lot) => lot.id !== lotId)!;
    expect(split).toMatchObject({ total: 10, movement: { kind: 'move', quantity: 4 } });
    expect(split.lots).toMatchObject([
      { id: lotId, quantity: 6, placeId: pantry },
      { quantity: 4, placeId: attic, expiresOn: '2028-05-01' },
    ]);
    expect(split.movement.lines.map((line) => [line.delta, line.fromPlace!.id, line.toPlace!.id, line.balanceAfter])).toEqual([
      [-4, pantry, attic, 6],
      [4, pantry, attic, 4],
    ]);
    const facts = data<{ facts: Array<{ lotId: string | null; field: string }> }>(await call(home, 'GET', `/products/${item}`)).facts;
    expect(facts.filter((fact) => fact.lotId === moved.id).map((fact) => fact.field).sort()).toEqual(['expiresOn', 'placeId', 'quantity']);

    // Equal dates: the rest joins the part that went before.
    const joined = await run('move', { lotId, toPlaceId: attic });
    expect(joined.movement.quantity).toBe(6);
    expect(joined.lots).toMatchObject([
      { id: lotId, quantity: 0 },
      { id: moved.id, quantity: 10, placeId: attic },
    ]);

    // Another date: it stays a lot of its own, and a whole lot keeps its id.
    const later = (await receive(item, 2, { placeId: pantry, expiresOn: '2029-01-01' })).lots[0]!.id;
    const whole = await run('move', { lotId: later, toPlaceId: attic });
    expect(whole).toMatchObject({ lots: [{ id: later, quantity: 2, placeId: attic }], movement: { quantity: 2, lines: [{ delta: 0, balanceAfter: 2 }] } });
    expect(code(await post(app, home, 'move', { lotId: later, toPlaceId: attic }))).toBe('ALREADY_THERE');
    expect((await history(`placeId=${attic}&productId=${item}`)).total).toBe(3);
    expect((await history(`placeId=${pantry}&productId=${item}`)).total).toBe(5);
  });

  it('moves and disposes of a thing that is tracked on its own', async () => {
    const item = await product('Invented drill');
    const drill = await made('/assets', { productId: item, placeId: pantry });
    const moved = await run('move', { assetId: drill.id, toPlaceId: attic });
    expect(moved).toMatchObject({ lots: [], total: null, movement: { quantity: 1 } });
    expect(moved.movement.lines).toMatchObject([{ assetId: drill.id, lotId: null, productName: 'Invented drill', delta: 0, balanceAfter: 1 }]);
    expect(code(await post(app, home, 'move', { assetId: drill.id, toPlaceId: attic }))).toBe('ALREADY_THERE');

    const gone = await run('dispose', { assetId: drill.id, reason: 'Given away' });
    expect(gone).toMatchObject({ lots: [], total: null, movement: { quantity: 1, lines: [{ delta: -1, balanceAfter: 0, toPlace: null }] } });
    const seen = data<{ placeId: string | null; archivedAt: string | null }>(await call(home, 'GET', `/assets/${drill.id}`));
    expect(seen.placeId).toBeNull();
    expect(seen.archivedAt).not.toBeNull();
    const again = await post(app, home, 'dispose', { assetId: drill.id, reason: 'Given away' });
    expect([again.statusCode, again.json()]).toMatchObject([409, { details: { available: 0 } }]);
    expect((await history(`assetId=${drill.id}`)).items.map((row) => row.kind)).toEqual(['dispose', 'move']);
  });

  it('moves everything in one place as one movement, leaving the places inside', async () => {
    const shelf = await place('Shelf', pantry);
    const from = await place('Closet');
    const to = await place('Cellar');
    const inside = await place('Box', from);
    const item = await product();
    const drill = await made('/assets', { productId: await product('Invented drill'), placeId: from });
    const here = (await receive(item, 3, { placeId: from })).lots[0]!.id;
    const also = (await receive(item, 2, { placeId: from })).lots[0]!.id;
    const deeper = (await receive(item, 1, { placeId: inside })).lots[0]!.id;
    await receive(item, 1, { placeId: shelf });

    const done = await run('move-all', { fromPlaceId: from, toPlaceId: to });
    expect(done).toMatchObject({ total: null, movement: { kind: 'move', quantity: 6 } });
    expect(done.movement.lines.every((line) => line.fromPlace!.id === from && line.toPlace!.id === to)).toBe(true);
    expect(done.movement.lines.map((line) => line.assetId).filter(Boolean)).toEqual([drill.id]);
    // The two equal lots end as one.
    expect(done.lots.map((lot) => [lot.id, lot.quantity, lot.placeId])).toEqual([
      [here, 5, to],
      [also, 0, from],
    ]);
    expect((await lotsOf(item)).find((lot) => lot.id === deeper)!.placeId).toBe(inside);
    const none = await post(app, home, 'move-all', { fromPlaceId: from, toPlaceId: to });
    expect([none.statusCode, code(none)]).toEqual([409, 'NOTHING_TO_MOVE']);
    const unknown = '00000000-0000-4000-8000-000000000000';
    expect((await post(app, home, 'move-all', { fromPlaceId: unknown, toPlaceId: to })).statusCode).toBe(404);
  });

  it('does not count an emptied lot, and lets its place be deleted', async () => {
    const shed = await place('Shed');
    const item = await product();
    const lotId = (await receive(item, 2, { placeId: shed })).lots[0]!.id;
    expect((await call(home, 'DELETE', `/places/${shed}`)).statusCode).toBe(409);
    await run('use', { lotId, quantity: 2 });
    expect(await contents(shed)).toMatchObject({ lots: 0 });
    const row = data<{ items: Array<{ productId: string; places: unknown[]; totalQuantity: number }> }>(
      await call(home, 'GET', '/inventory?pageSize=100'),
    ).items.find((each) => each.productId === item);
    expect(row).toMatchObject({ totalQuantity: 0, places: [] });

    expect((await call(home, 'DELETE', `/places/${shed}`)).statusCode).toBeLessThan(300);
    expect(await lotsOf(item)).toMatchObject([{ id: lotId, quantity: 0, placeId: null }]);
    // The history stays; the deleted place has no name any more.
    expect((await history(`productId=${item}`)).items.map((each) => each.lines[0]!.fromPlace)).toEqual([null, null]);
  });

  it('does not change the place of an asset through an edit', async () => {
    const drill = await made<{ id: string; updatedAt: string }>('/assets', { productId: await product('Invented drill'), placeId: pantry });
    const res = await call(home, 'PATCH', `/assets/${drill.id}`, { updatedAt: drill.updatedAt, placeId: attic });
    expect(res.statusCode).toBe(400);
  });
});

describe('who may, and isolation', () => {
  it('lets a viewer read and refuses every command', async () => {
    const item = await product();
    const lotId = (await receive(item, 2)).lots[0]!.id;
    expect((await call(viewer, 'GET', `/movements?productId=${item}`)).statusCode).toBe(200);
    for (const command of ['receive', 'use', 'move', 'move-all', 'adjust', 'dispose', '00000000-0000-4000-8000-000000000000/undo']) {
      expect((await post(app, viewer, command, {})).statusCode).toBe(403);
      expect((await app.inject({ method: 'POST', url: `/api/movements/${command}` })).statusCode).toBe(401);
    }
    expect((await app.inject({ method: 'GET', url: '/api/movements' })).statusCode).toBe(401);
    expect((await lotsOf(item)).map((lot) => [lot.id, lot.quantity])).toEqual([[lotId, 2]]);
  });

  it('answers another household with 404 or nothing, and changes nothing', async () => {
    const item = await product();
    const lotId = (await receive(item, 2, { placeId: pantry })).lots[0]!.id;
    const drill = await made('/assets', { productId: item, placeId: pantry });
    const theirProperty = (await made('/properties', { name: 'Lake cabin', kind: 'cabin' }, other)).id;
    const theirPlace = await place('Porch', null, other, theirProperty);
    for (const [command, payload] of [
      ['receive', { productId: item, quantity: 1 }],
      ['use', { lotId, quantity: 1 }],
      ['adjust', { lotId, countedQuantity: 9 }],
      ['move', { lotId, toPlaceId: theirPlace }],
      ['move', { assetId: drill.id, toPlaceId: theirPlace }],
      ['dispose', { lotId, reason: 'Broken' }],
      ['dispose', { assetId: drill.id, reason: 'Broken' }],
      ['move-all', { fromPlaceId: pantry, toPlaceId: theirPlace }],
    ] as const) {
      expect([command, (await post(app, other, command, payload)).statusCode]).toEqual([command, 404]);
    }
    for (const query of ['', `productId=${item}`, `assetId=${drill.id}`, `placeId=${pantry}`]) {
      expect((await history(query, other)).items).toEqual([]);
    }
    // And my lot cannot be put in their place.
    expect((await post(app, home, 'move', { lotId, toPlaceId: theirPlace })).statusCode).toBe(404);
    expect((await lotsOf(item))[0]).toMatchObject({ quantity: 2, placeId: pantry });

    // The same key in two households is two keys.
    const theirs = await product('Invented theirs', other);
    const key = `shared-${lotId}`;
    await run('use', { lotId, quantity: 1 }, key);
    expect((await post(app, other, 'receive', { productId: theirs, quantity: 1 }, key)).statusCode).toBe(201);
  });
});

describe('the ledger itself', () => {
  const inOurs = <R>(fn: (tx: Prisma.TransactionClient) => Promise<R>) => prisma().runInOrg(households.orgIds[0], fn);
  const prisma = () => app.get(PrismaService);

  it('cannot be changed or deleted by the application', async () => {
    const done = await receive(await product(), 2);
    const { id } = done.movement;
    const attempts = [
      () => inOurs((tx) => tx.inventoryMovement.update({ where: { id }, data: { note: 'rewritten' } })),
      () => inOurs((tx) => tx.inventoryMovement.update({ where: { id }, data: { actorUserId: null, note: 'rewritten' } })),
      () => inOurs((tx) => tx.inventoryMovement.delete({ where: { id } })),
      () => inOurs((tx) => tx.movementLine.updateMany({ where: { movementId: id }, data: { delta: 99 } })),
      () => inOurs((tx) => tx.movementLine.deleteMany({ where: { movementId: id } })),
    ];
    for (const attempt of attempts) await expect(attempt()).rejects.toThrow(/append-only/);
    // Not even with row-level security off may a row be rewritten.
    await expect(
      app.get(PrismaSystemService).runAsSystem('migration-tooling', (tx) => tx.movementLine.updateMany({ where: { movementId: id }, data: { delta: 99 } })),
    ).rejects.toThrow(/append-only/);
    expect(await inOurs((tx) => tx.movementLine.findMany({ where: { movementId: id }, select: { delta: true } }))).toHaveLength(1);
  });

  it('keeps the history when a person is deleted, clearing only who did it', async () => {
    const system = app.get(PrismaSystemService);
    const done = await receive(await product(), 2);
    const { id } = done.movement;
    const read = () => inOurs((tx) => tx.inventoryMovement.findUniqueOrThrow({ where: { id } }));
    const person = await system.runAsSystem('migration-tooling', (tx) =>
      tx.user.create({ data: { email: `leaver-${id}@example.test`, displayName: 'Leaver' } }),
    );
    const theirs = await inOurs((tx) =>
      tx.inventoryMovement.create({
        data: { orgId: households.orgIds[0], kind: 'use', via: 'web', actorUserId: person.id, idempotencyKey: `leaver-${id}`, requestHash: 'x', occurredAt: new Date() },
      }),
    );
    const before = await inOurs((tx) => tx.inventoryMovement.findUniqueOrThrow({ where: { id: theirs.id } }));
    await system.runAsSystem('migration-tooling', (tx) => tx.user.delete({ where: { id: person.id } }));
    expect(await inOurs((tx) => tx.inventoryMovement.findUniqueOrThrow({ where: { id: theirs.id } }))).toEqual({ ...before, actorUserId: null });
    expect((await read()).actorUserId).not.toBeNull();
  });

  it('is deleted with its household, by the platform offboarding', async () => {
    const system = app.get(PrismaSystemService);
    const gone = await createHouseholds(app);
    const orgId = gone.orgIds[0];
    const theirProperty = (await made('/properties', { name: 'Old flat', kind: 'home' }, gone.home)).id;
    const room = await place('Room', null, gone.home, theirProperty);
    const item = await product('Invented thing', gone.home);
    const res = await post(app, gone.home, 'receive', { productId: item, quantity: 3, placeId: room });
    const lotId = data<Done>(res).lots[0]!.id;
    await post(app, gone.home, 'use', { lotId, quantity: 1 });
    const count = () =>
      system.runAsSystem('migration-tooling', async (tx) => [
        await tx.inventoryMovement.count({ where: { orgId } }),
        await tx.movementLine.count({ where: { orgId } }),
        await tx.organization.count({ where: { id: orgId } }),
      ]);
    expect(await count()).toEqual([2, 2, 1]);

    const job = await system.runAsSystem('migration-tooling', async (tx) => {
      const { userId } = await tx.membership.findFirstOrThrow({ where: { orgId } });
      const payload = { orgId, actorUserId: userId, userDisposition: 'keep' };
      return tx.job.create({ data: { type: 'org.offboard', reason: 'rerun', status: 'running', payload } });
    });
    await app.get(OrgOffboardHandler).process(job as never);
    expect(await count()).toEqual([0, 0, 0]);
    await system.runAsSystem('migration-tooling', (tx) => tx.job.delete({ where: { id: job.id } }));
    await gone.remove();
  });

  it('gets an opening movement for each lot that existed before it', async () => {
    // The data step of the migration, run again over a lot with no history, and rolled back.
    const migrations = join(__dirname, '..', '..', 'prisma', 'migrations');
    const folder = readdirSync(migrations).find((name) => name.endsWith('_add_movements'))!;
    const sql = readFileSync(join(migrations, folder, 'migration.sql'), 'utf8');
    const step = /^BEGIN;\n([\s\S]*?)^COMMIT;/m.exec(sql)![1]!;
    const item = await product();
    const client = new Client({ connectionString: process.env.DATABASE_URL || buildDatabaseUrl(process.env) });
    await client.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.rls_bypass', 'on', true)");
      const lot = await client.query(
        `INSERT INTO stock_lots (id, org_id, product_id, place_id, quantity, updated_at)
         VALUES (gen_random_uuid(), $1, $2, $3, 7.5, now()) RETURNING id, created_at`,
        [households.orgIds[0], item, pantry],
      );
      await client.query(step);
      const opening = await client.query(
        `SELECT m.kind, m.note, m.actor_user_id, m.occurred_at, x.delta::float8, x.balance_after::float8, x.to_place_id
         FROM movement_lines x JOIN inventory_movements m ON m.id = x.movement_id WHERE x.lot_id = $1`,
        [lot.rows[0].id],
      );
      expect(opening.rows).toEqual([
        {
          kind: 'receive',
          note: 'Opening balance',
          actor_user_id: null,
          occurred_at: lot.rows[0].created_at,
          delta: 7.5,
          balance_after: 7.5,
          to_place_id: pantry,
        },
      ]);
    } finally {
      await client.query('ROLLBACK');
      await client.end();
    }
  });

  it('explains every balance of the household', async () => {
    const rows = await balances(app, households.orgIds[0]);
    expect(rows.filter((row) => row.history !== row.quantity || row.last !== row.quantity)).toEqual([]);
  });
});
