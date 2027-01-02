// Purchases (#59) on real PostgreSQL, as an ordinary role, so row-level
// security is in force. Every seller and number is invented.
import type { NestFastifyApplication } from '@nestjs/platform-fastify';

process.env.TENANCY_MODE = 'multi';

import { createApp } from '../../src/main';
import { PrismaSystemService } from '../../src/prisma/prisma-system.service';
import { connectStore, upload } from '../evidence/household-data';
import { call as request, createHouseholds, data, type Households, type Method } from '../places/households';

let app: NestFastifyApplication;
let households: Households;
let home: string;
let other: string;
let viewer: string;
let pantry: string;

interface Line {
  id: string;
  lotId: string | null;
  assetId: string | null;
  productId: string | null;
  quantity: number | null;
  unitPrice: number | null;
}
interface Purchase {
  id: string;
  seller: string | null;
  returnBy: string | null;
  returnByBasis: string | null;
  returnDays: number | null;
  lines: Line[];
  documents: Array<{ evidenceId: string; kind: string }>;
  facts: Array<{ field: string; source: string }>;
  created?: Array<{ productId: string }>;
}

const call = (token: string, method: Method, url: string, payload?: object) => request(app, token, method, url, payload);
const record = (payload: object, token = home) => call(token, 'POST', '/purchases', payload);
async function recorded(payload: object): Promise<Purchase> {
  const res = await record(payload);
  expect([res.statusCode, res.statusCode === 201 ? '' : res.body]).toEqual([201, '']);
  return data<Purchase>(res);
}
const code = (res: { json: () => unknown }) => (res.json() as { code?: string }).code;
const names = async (url: string, token = home) => data<{ items: Array<{ name: string }> }>(await call(token, 'GET', url)).items.map((row) => row.name).sort();
const item = (name: string) => ({ kind: 'stock', name, quantity: 4, placeId: pantry });

beforeAll(async () => {
  connectStore();
  app = await createApp();
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  households = await createHouseholds(app);
  ({ home, viewer, other } = households);
  const hillside = data<{ id: string }>(await call(home, 'POST', '/properties', { name: 'Hillside house', kind: 'home' })).id;
  pantry = data<{ id: string }>(await call(home, 'POST', '/places', { propertyId: hillside, parentId: null, name: 'Pantry', kind: 'room' })).id;
});

afterAll(async () => {
  // The uploaded file keeps its household from being deleted.
  await app?.get(PrismaSystemService).runAsSystem('migration-tooling', async (tx) => {
    const where = { orgId: { in: households.orgIds } };
    await tx.evidence.deleteMany({ where });
    await tx.storageObject.deleteMany({ where });
  });
  await households?.remove();
  await app?.close();
});

describe('purchases', () => {
  let order: Purchase;

  it('records two new items and a document on one purchase, with how each value is known', async () => {
    const objectId = await upload(app, home, 'invented-invoice.png');
    const file = data<{ id: string }>(await call(home, 'POST', '/evidence', { storageObjectId: objectId, kind: 'invoice' }));
    order = await recorded({
      seller: 'Northgate Hardware',
      orderNumber: 'NG-20418',
      purchasedOn: '2026-12-12',
      currency: 'USD',
      total: 153.5,
      lines: [
        { item: item('Invented bulb'), unitPrice: 2.99 },
        { item: { kind: 'asset', name: 'Invented drill' }, unitPrice: 129 },
      ],
      evidenceIds: [file.id],
    });
    expect(order.lines.map((line) => [Boolean(line.lotId), Boolean(line.assetId), line.quantity, line.unitPrice])).toEqual([
      [true, false, 4, 2.99],
      [false, true, 1, 129],
    ]);
    expect(order.documents).toEqual([expect.objectContaining({ evidenceId: file.id, kind: 'invoice' })]);
    expect(order.facts).toContainEqual({ field: 'orderNumber', source: 'stated' });
    const [bulb] = order.lines;
    expect(data<{ items: Purchase[] }>(await call(home, 'GET', `/purchases?productId=${bulb!.productId}`)).items.map((each) => each.id)).toEqual([order.id]);
  });

  it('refuses the same order twice and names the one to add to, adding nothing', async () => {
    const before = await names('/inventory');
    const again = await record({ seller: 'northgate hardware', orderNumber: 'ng-20418', lines: [{ item: item('Invented gloves') }] });
    expect([again.statusCode, code(again)]).toEqual([409, 'PURCHASE_EXISTS']);
    expect((again.json() as { details: { purchaseId: string } }).details.purchaseId).toBe(order.id);
    expect(await names('/inventory')).toEqual(before);

    const added = await call(home, 'POST', `/purchases/${order.id}/lines`, { lines: [{ item: item('Invented gloves'), unitPrice: 9 }] });
    expect(added.statusCode).toBe(201);
    expect(data<Purchase>(added).lines).toHaveLength(3);
  });

  it('keeps all or nothing when a line is refused', async () => {
    const before = await names('/inventory');
    const res = await record({ seller: 'Parcel Lane', lines: [{ item: item('Invented tape') }, { lotId: '00000000-0000-4000-8000-000000000000' }] });
    expect(res.statusCode).toBe(404);
    expect(await names('/inventory')).toEqual(before);
    expect(await names('/purchases/sellers')).toEqual(['Northgate Hardware']);
  });

  it('needs a seller, a date or a number', async () => {
    expect((await record({ total: 3 })).statusCode).toBe(400);
    const res = await call(home, 'PATCH', `/purchases/${order.id}`, { seller: null, orderNumber: null, purchasedOn: null });
    expect([res.statusCode, code(res)]).toEqual([400, 'PURCHASE_NEEDS_IDENTITY']);
  });

  it('estimates a return date from the days a person set, and filters by it and by seller', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const res = await call(home, 'PATCH', `/purchases/${order.id}`, { purchasedOn: today, returnDays: 30 });
    expect(data<Purchase>(res)).toMatchObject({ returnByBasis: 'estimated', returnDays: 30 });
    expect(await names('/inventory?returnable=true&timeZone=Europe/Madrid')).toEqual(['Invented bulb', 'Invented drill', 'Invented gloves']);
    expect(await names('/inventory?seller=northgate%20hardware')).toHaveLength(3);

    const typed = data<Purchase>(await call(home, 'PATCH', `/purchases/${order.id}`, { returnBy: '2020-01-30' }));
    expect(typed).toMatchObject({ returnBy: '2020-01-30', returnByBasis: 'typed' });
    expect(await names('/inventory?returnable=true')).toEqual([]);
    await call(home, 'PATCH', `/purchases/${order.id}`, { purchasedOn: '2026-12-12', returnBy: null });
  });

  it('is found by search: seller, month and order number', async () => {
    const found = async (q: string) => names(`/search?q=${encodeURIComponent(q)}`);
    expect(await found('from Northgate')).toEqual(['Invented bulb', 'Invented drill', 'Invented gloves']);
    expect(await found('drill bought in December 2026')).toEqual(['Invented drill']);
    expect(await found('order NG-20418')).toEqual(['Invented bulb', 'Invented drill', 'Invented gloves']);
  });

  it('is for its own household, and for writers', async () => {
    expect((await call(other, 'GET', `/purchases/${order.id}`)).statusCode).toBe(404);
    expect((await call(other, 'PATCH', `/purchases/${order.id}`, { total: 1 })).statusCode).toBe(404);
    expect((await call(other, 'POST', `/purchases/${order.id}/lines`, { lines: [{ description: 'x' }] })).statusCode).toBe(404);
    expect((await call(other, 'DELETE', `/purchases/${order.id}`)).statusCode).toBe(404);
    expect((await record({ seller: 'Other shop', lines: [{ lotId: order.lines[0]!.lotId }] }, other)).statusCode).toBe(404);
    expect(await names('/purchases/sellers', other)).toEqual([]);
    expect((await record({ seller: 'Parcel Lane' }, viewer)).statusCode).toBe(403);
    expect((await call(viewer, 'GET', `/purchases/${order.id}`)).statusCode).toBe(200);
    expect(data<Purchase>(await call(home, 'GET', `/purchases/${order.id}`)).lines).toHaveLength(3);
  });

  it('deleting a purchase keeps its items and its files', async () => {
    expect((await call(home, 'DELETE', `/purchases/${order.id}`)).statusCode).toBe(204);
    expect((await call(home, 'GET', `/purchases/${order.id}`)).statusCode).toBe(404);
    expect(await names('/inventory')).toEqual(['Invented bulb', 'Invented drill', 'Invented gloves']);
    expect((await call(home, 'GET', `/evidence/${order.documents[0]!.evidenceId}`)).statusCode).toBe(200);
  });
});
