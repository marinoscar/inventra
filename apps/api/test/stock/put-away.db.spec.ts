// Putting away (#122) on real PostgreSQL, as an ordinary role, so row-level
// security is in force. Every seller and name is invented.
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { randomUUID } from 'node:crypto';

process.env.TENANCY_MODE = 'multi';

import { createApp } from '../../src/main';
import { call, createHouseholds, data, type Households, type Method } from '../places/households';

let app: NestFastifyApplication;
let households: Households;
let home: string;
let other: string;
let viewer: string;
let garage: string;
let shelf: string;

interface Waiting {
  lotId: string | null;
  assetId: string | null;
  name: string;
  quantity: number;
  purchase: { seller: string | null } | null;
}

const send = (token: string, method: Method, url: string, payload?: object) => call(app, token, method, url, payload);
const keyed = (url: string, payload: object, key: string, token = home) =>
  app.inject({ method: 'POST', url: `/api${url}`, payload, headers: { authorization: `Bearer ${token}`, 'idempotency-key': key } });
const waiting = async (token = home) => data<{ items: Waiting[]; total: number }>(await send(token, 'GET', '/movements/put-away'));
const named = async (name: string) => (await waiting()).items.filter((item) => item.name === name);
const code = (res: { json: () => unknown }) => (res.json() as { code?: string }).code;
const of = ({ lotId, assetId }: Waiting) => (lotId ? { lotId } : { assetId: assetId! });
const add = (name: string, quantity: number, kind = 'stock') =>
  send(home, 'POST', '/inventory/items', { kind, name, ...(kind === 'stock' ? { quantity } : {}) });

beforeAll(async () => {
  app = await createApp();
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  households = await createHouseholds(app);
  ({ home, viewer, other } = households);
  const hillside = data<{ id: string }>(await send(home, 'POST', '/properties', { name: 'Hillside house', kind: 'home' })).id;
  const place = async (name: string) => data<{ id: string }>(await send(home, 'POST', '/places', { propertyId: hillside, parentId: null, name, kind: 'room' })).id;
  garage = await place('Garage');
  shelf = await place('Shelf');
  const bought = await send(home, 'POST', '/purchases', {
    seller: 'Northgate Hardware',
    purchasedOn: '2026-12-12',
    lines: [{ item: { kind: 'stock', name: 'LED bulb', quantity: 8 } }, { item: { kind: 'asset', name: 'Cordless drill' } }],
  });
  expect(bought.statusCode).toBe(201);
  await add('Claw hammer', 1);
});

afterAll(async () => {
  await households?.remove();
  await app?.close();
});

describe('put away', () => {
  it('lists what has no place, purchases first', async () => {
    const list = await waiting();
    expect(list.total).toBe(3);
    expect(list.items.map((item) => item.purchase?.seller ?? null)).toEqual(['Northgate Hardware', 'Northgate Hardware', null]);
  });

  it('puts several away at once, splits a quantity, answers the same for the same key, and undoes all of it', async () => {
    const [bulb] = await named('LED bulb');
    const [drill] = await named('Cordless drill');
    const body = { toPlaceId: garage, items: [{ ...of(bulb!), quantity: 2 }, of(drill!)] };
    const key = randomUUID();
    const first = await keyed('/movements/put-away', body, key);
    expect([first.statusCode, first.statusCode === 201 ? '' : first.body]).toEqual([201, '']);
    const { movementIds } = data<{ movementIds: string[] }>(first);
    expect(movementIds).toHaveLength(2);
    expect(data(await keyed('/movements/put-away', body, key))).toEqual({ movementIds });
    expect(code(await keyed('/movements/put-away', { ...body, toPlaceId: shelf }, key))).toBe('IDEMPOTENCY_KEY_REUSED');
    expect((await named('LED bulb')).map((item) => item.quantity)).toEqual([6]);
    expect((await waiting()).total).toBe(2);

    const undone = await keyed('/movements/put-away/undo', { movementIds }, randomUUID());
    expect(undone.statusCode).toBe(201);
    expect((await waiting()).total).toBe(3);
    expect((await named('LED bulb')).reduce((sum, item) => sum + item.quantity, 0)).toBe(8);
  });

  it('stops all, with its name, when one was moved meanwhile', async () => {
    const [bulb] = await named('LED bulb');
    const [hammer] = await named('Claw hammer');
    expect((await keyed('/movements/put-away', { toPlaceId: shelf, items: [of(hammer!)] }, randomUUID())).statusCode).toBe(201);
    const res = await keyed('/movements/put-away', { toPlaceId: garage, items: [of(bulb!), of(hammer!)] }, randomUUID());
    expect([res.statusCode, code(res)]).toEqual([409, 'NOT_WAITING']);
    expect((res.json() as { message: string }).message).toContain('Claw hammer');
    expect((await named('LED bulb')).length).toBeGreaterThan(0);
  });

  it('shows and changes nothing of another household, and refuses a viewer', async () => {
    const [bulb] = await named('LED bulb');
    expect((await waiting(other)).total).toBe(0);
    const theirs = await keyed('/movements/put-away', { toPlaceId: garage, items: [of(bulb!)] }, randomUUID(), other);
    expect(theirs.statusCode).toBe(404);
    expect((await keyed('/movements/put-away', { toPlaceId: garage, items: [of(bulb!)] }, randomUUID(), viewer)).statusCode).toBe(403);
    expect((await named('LED bulb')).length).toBeGreaterThan(0);
  });
});
