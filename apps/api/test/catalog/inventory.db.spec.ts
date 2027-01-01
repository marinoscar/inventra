// Products, assets and stock lots on real PostgreSQL, as an ordinary role, so
// row-level security is in force. Multi-organization mode, to have two households.
import { Logger } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';

process.env.TENANCY_MODE = 'multi';

import { createApp } from '../../src/main';
import { PrismaService } from '../../src/prisma/prisma.service';
import { call as request, createHouseholds, data, type Households, type Method } from '../places/households';

let app: NestFastifyApplication;
let households: Households;
let home: string;
let other: string;
let viewer: string;
let pantry: string;
let cellar: string;

interface Fact {
  productId: string | null;
  assetId: string | null;
  lotId: string | null;
  field: string;
  source: string;
}
interface Lot {
  id: string;
  quantity: number;
  state: string;
  placeId: string | null;
  place: { propertyName: string; path: string[] } | null;
  expiresOn: string | null;
  updatedAt: string;
  lastConfirmedAt: string | null;
}
interface Asset {
  id: string;
  name: string | null;
  condition: string;
  placeId: string | null;
  archivedAt: string | null;
  updatedAt: string;
}
interface Product {
  id: string;
  name: string;
  unit: string;
  keepAtLeast: number | null;
  archivedAt: string | null;
  updatedAt: string;
  totalQuantity: number;
  lots: Lot[];
  assets: Asset[];
  facts: Fact[];
}

const call = (token: string, method: Method, url: string, payload?: object) => request(app, token, method, url, payload);
const code = (res: { json: () => unknown }): string => (res.json() as { code: string }).code;

async function made<T>(token: string, url: string, payload: object): Promise<T> {
  const res = await call(token, 'POST', url, payload);
  expect([url, res.statusCode]).toEqual([url, 201]);
  return data<T>(res);
}
const product = (extra: object = {}) => made<Product>(home, '/products', { name: 'Invented glue', ...extra });
const lot = (productId: string, extra: object = {}) => made<Lot>(home, '/lots', { productId, quantity: 1, ...extra });
const asset = (productId: string, extra: object = {}) => made<Asset>(home, '/assets', { productId, ...extra });
const detail = async (id: string) => data<Product>(await call(home, 'GET', `/products/${id}`));
const sources = (facts: Fact[], key: 'productId' | 'assetId' | 'lotId', id: string) =>
  Object.fromEntries(facts.filter((fact) => fact[key] === id).map((fact) => [fact.field, fact.source]));

async function place(token: string, propertyId: string, name: string, parentId: string | null = null): Promise<string> {
  return (await made<{ id: string }>(token, '/places', { propertyId, parentId, name, kind: 'room' })).id;
}

beforeAll(async () => {
  app = await createApp();
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  households = await createHouseholds(app);
  ({ home, viewer, other } = households);
  const hillside = (await made<{ id: string }>(home, '/properties', { name: 'Hillside house', kind: 'home' })).id;
  pantry = await place(home, hillside, 'Pantry');
  cellar = await place(home, hillside, 'Cellar');
});

afterAll(async () => {
  await households?.remove();
  await app?.close();
});

describe('products, assets and lots', () => {
  it('keeps two lots of one product with their own dates and places', async () => {
    const item = await product({ unit: 'tube', keepAtLeast: 2, codes: [{ kind: 'qr', code: 'invented-1' }] });
    await lot(item.id, { placeId: pantry, quantity: 4, expiresOn: '2027-06-30' });
    await lot(item.id, { placeId: cellar, quantity: 2.5, expiresOn: '2028-01-15', state: 'open' });
    await lot(item.id);
    const seen = await detail(item.id);
    expect(seen).toMatchObject({ unit: 'tube', keepAtLeast: 2, totalQuantity: 7.5, codes: [{ kind: 'qr', code: 'invented-1' }] });
    expect(seen.lots.map((row) => [row.place?.path.join('/') ?? null, row.quantity, row.expiresOn, row.state])).toEqual([
      ['Pantry', 4, '2027-06-30', 'sealed'],
      ['Cellar', 2.5, '2028-01-15', 'open'],
      [null, 1, null, 'sealed'],
    ]);
    expect(seen.lots[0]?.place?.propertyName).toBe('Hillside house');
    expect(sources(seen.facts, 'productId', item.id)).toEqual({ name: 'stated', unit: 'stated', keepAtLeast: 'stated', codes: 'stated' });
    expect(sources(seen.facts, 'lotId', seen.lots[0]!.id)).toEqual({ quantity: 'stated', placeId: 'stated', expiresOn: 'stated' });
  });

  it('reads one lot by id, and says who recorded each fact', async () => {
    const item = await product({ name: 'Invented filler' });
    const held = await lot(item.id, { placeId: pantry, expiresOn: '2027-06-30' });
    const res = await call(viewer, 'GET', `/lots/${held.id}`);
    expect(res.statusCode).toBe(200);
    expect(data(res)).toMatchObject({ id: held.id, productId: item.id, expiresOn: '2027-06-30', place: { path: ['Pantry'] } });
    expect((await call(other, 'GET', `/lots/${held.id}`)).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: `/api/lots/${held.id}` })).statusCode).toBe(401);
    const facts = (await detail(item.id)).facts as unknown as Array<{ recordedBy: { name: string } | null; recordedAt: string }>;
    expect(facts.length).toBeGreaterThan(0);
    expect(facts.every((fact) => fact.recordedBy?.name === 'owner' && !Number.isNaN(Date.parse(fact.recordedAt)))).toBe(true);
  });

  it('keeps an asset as exactly one thing', async () => {
    const item = await product({ name: 'Invented drill' });
    const drill = await asset(item.id, { serialNumber: 'SN-INVENTED-1', placeId: pantry });
    expect(drill).toMatchObject({ condition: 'working', name: null });
    expect(drill).not.toHaveProperty('quantity');
    expect((await call(home, 'POST', '/assets', { productId: item.id, quantity: 3 })).statusCode).toBe(400);
    expect((await call(home, 'PATCH', `/assets/${drill.id}`, { updatedAt: drill.updatedAt, quantity: 3 })).statusCode).toBe(400);
    const columns = await app.get(PrismaService).$queryRaw<{ column_name: string }[]>`
      SELECT column_name FROM information_schema.columns WHERE table_name = 'assets'`;
    expect(columns.length).toBeGreaterThan(0);
    expect(columns.map((row) => row.column_name)).not.toContain('quantity');
    expect((await detail(item.id)).assets.map((row) => row.id)).toEqual([drill.id]);
  });

  it('refuses a stale change and changes nothing', async () => {
    const item = await product();
    const held = await lot(item.id);
    const tool = await asset(item.id);
    const changes: Array<[string, { id: string; updatedAt: string }, object, object]> = [
      ['products', item, { brand: 'First' }, { brand: 'Second' }],
      ['lots', held, { state: 'open' }, { expiresOn: '2027-03-01' }],
      ['assets', tool, { condition: 'broken' }, { condition: 'needs_repair' }],
    ];
    for (const [kind, record, first, second] of changes) {
      const url = `/${kind}/${record.id}`;
      expect((await call(home, 'PATCH', url, { updatedAt: record.updatedAt, ...first })).statusCode).toBe(200);
      const stale = await call(home, 'PATCH', url, { updatedAt: record.updatedAt, ...second });
      expect([kind, stale.statusCode, code(stale)]).toEqual([kind, 409, 'RECORD_CHANGED']);
    }
    const seen = await detail(item.id);
    expect(seen).toMatchObject({ brand: 'First', lots: [{ state: 'open', expiresOn: null }], assets: [{ condition: 'broken' }] });
  });

  it('never changes a quantity or a place through a lot', async () => {
    const item = await product();
    const held = await lot(item.id, { placeId: pantry, quantity: 3 });
    for (const extra of [{ quantity: 9 }, { placeId: cellar }]) {
      const res = await call(home, 'PATCH', `/lots/${held.id}`, { updatedAt: held.updatedAt, state: 'open', ...extra });
      expect(res.statusCode).toBe(400);
    }
    expect((await detail(item.id)).lots[0]).toMatchObject({ quantity: 3, placeId: pantry, state: 'sealed' });
  });

  it('records what a person checked as observed, and only a new value takes it back to stated', async () => {
    const item = await product();
    const held = await lot(item.id, { placeId: pantry, expiresOn: '2027-04-01' });
    const patch = async (updatedAt: string, body: object) => {
      const res = await call(home, 'PATCH', `/lots/${held.id}`, { updatedAt, ...body });
      expect(res.statusCode).toBe(200);
      return data<Lot>(res);
    };
    const checked = await patch(held.updatedAt, { checked: true });
    expect(checked.lastConfirmedAt).not.toBeNull();
    const facts = async () => sources((await detail(item.id)).facts, 'lotId', held.id);
    expect(await facts()).toEqual({ quantity: 'observed', placeId: 'observed', expiresOn: 'stated' });
    const again = await patch(checked.updatedAt, { expiresOn: '2027-04-01', checked: true });
    const same = await patch(again.updatedAt, { expiresOn: '2027-04-01' });
    expect((await facts()).expiresOn).toBe('observed');
    const moved = await patch(same.updatedAt, { expiresOn: '2027-05-01' });
    expect((await facts()).expiresOn).toBe('stated');
    await patch(moved.updatedAt, { expiresOn: null });
    expect((await facts()).expiresOn).toBeUndefined();
  });

  it('refuses to archive a product with stock left, saying how much', async () => {
    const item = await product({ unit: 'box' });
    await lot(item.id, { quantity: 2 });
    await lot(item.id, { quantity: 0.5 });
    const res = await call(home, 'POST', `/products/${item.id}/archive`);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: 'PRODUCT_HAS_STOCK', details: { quantity: 2.5, unit: 'box' } });
    expect((await detail(item.id)).archivedAt).toBeNull();
  });

  it('archives and restores a product and an asset; an archived product takes nothing new', async () => {
    const item = await product({ name: 'Invented lamp' });
    const lamp = await asset(item.id);
    expect(data<Asset>(await call(home, 'POST', `/assets/${lamp.id}/archive`)).archivedAt).not.toBeNull();
    expect(data<Asset>(await call(home, 'POST', `/assets/${lamp.id}/restore`)).archivedAt).toBeNull();
    expect((await call(home, 'POST', `/products/${item.id}/archive`)).statusCode).toBe(200);
    for (const [url, payload] of [
      ['/lots', { productId: item.id, quantity: 1 }],
      ['/assets', { productId: item.id }],
    ] as const) {
      expect(code(await call(home, 'POST', url, payload))).toBe('PRODUCT_ARCHIVED');
    }
    const list = async (query: string) =>
      data<{ items: Product[]; total: number }>(await call(home, 'GET', `/products?pageSize=100${query}`)).items.map((row) => row.id);
    expect(await list('')).not.toContain(item.id);
    expect(await list('&archived=true')).toContain(item.id);
    expect((await call(home, 'POST', `/products/${item.id}/restore`)).statusCode).toBe(200);
    expect(await list('')).toContain(item.id);
  });

  it('keeps a code on one product of a household, and lets another household use it', async () => {
    const codes = [{ kind: 'ean13', code: '0000000000017' }];
    const first = await product({ codes });
    const again = await call(home, 'POST', '/products', { name: 'Invented copy', codes });
    expect([again.statusCode, code(again)]).toEqual([409, 'PRODUCT_CODE_TAKEN']);
    const second = await product();
    const taken = await call(home, 'PATCH', `/products/${second.id}`, { updatedAt: second.updatedAt, codes });
    expect(code(taken)).toBe('PRODUCT_CODE_TAKEN');
    expect((await call(home, 'PATCH', `/products/${first.id}`, { updatedAt: first.updatedAt, codes })).statusCode).toBe(200);
    await made(other, '/products', { name: 'Invented theirs', codes });
  });

  it('refuses to delete a place holding a lot or an asset, counting both', async () => {
    const hillside = (await made<{ id: string }>(home, '/properties', { name: 'Lake cabin', kind: 'cabin' })).id;
    const shed = await place(home, hillside, 'Shed');
    const item = await product();
    await lot(item.id, { placeId: shed });
    const saw = await asset(item.id, { placeId: shed });
    await call(home, 'POST', `/assets/${saw.id}/archive`);
    const refused = await call(home, 'DELETE', `/places/${shed}`);
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({ code: 'PLACE_NOT_EMPTY', details: { places: 0, lots: 1, assets: 1 } });
    const rows = data<Array<{ id: string; contents: object }>>(await call(home, 'GET', `/properties/${hillside}/places`));
    expect(rows[0]?.contents).toEqual({ places: 0, lots: 1, assets: 1 });
  });

  it('puts nothing in an archived or unknown place', async () => {
    const hillside = (await made<{ id: string }>(home, '/properties', { name: 'Storage unit', kind: 'storage' })).id;
    const bay = await place(home, hillside, 'Bay');
    const inside = await place(home, hillside, 'Crate', bay);
    await call(home, 'POST', `/places/${bay}/archive`);
    const item = await product();
    const tool = await asset(item.id);
    expect(code(await call(home, 'POST', '/lots', { productId: item.id, quantity: 1, placeId: inside }))).toBe('PLACE_ARCHIVED');
    expect(code(await call(home, 'POST', '/assets', { productId: item.id, placeId: bay }))).toBe('PLACE_ARCHIVED');
    const move = await app.inject({
      method: 'POST',
      url: '/api/movements/move',
      headers: { authorization: `Bearer ${home}`, 'idempotency-key': `archived-${tool.id}` },
      payload: { assetId: tool.id, toPlaceId: bay },
    });
    expect(code(move)).toBe('PLACE_ARCHIVED');
    const unknown = '00000000-0000-4000-8000-000000000000';
    expect((await call(home, 'POST', '/lots', { productId: item.id, quantity: 1, placeId: unknown })).statusCode).toBe(404);
    expect((await call(home, 'POST', '/lots', { productId: unknown, quantity: 1 })).statusCode).toBe(404);
  });

  it('answers 404 to another household on every route, and changes nothing', async () => {
    const item = await product();
    const held = await lot(item.id, { placeId: pantry });
    const tool = await asset(item.id);
    const theirs = await made<Product>(other, '/products', { name: 'Invented theirs too' });
    const theirTool = await made<Asset>(other, '/assets', { productId: theirs.id });
    const before = await detail(item.id);
    const attempts: Array<[Method, string, object?]> = [
      ['GET', `/products/${item.id}`],
      ['PATCH', `/products/${item.id}`, { updatedAt: item.updatedAt, name: 'Taken' }],
      ['POST', `/products/${item.id}/archive`],
      ['POST', `/products/${item.id}/restore`],
      ['POST', '/assets', { productId: item.id }],
      ['POST', '/assets', { productId: theirs.id, placeId: pantry }],
      ['PATCH', `/assets/${tool.id}`, { updatedAt: tool.updatedAt, condition: 'broken' }],
      // A place is not a field of an edit: it is refused before anything is looked up.
      ['POST', `/assets/${tool.id}/archive`],
      ['POST', `/assets/${tool.id}/restore`],
      ['POST', '/lots', { productId: item.id, quantity: 1 }],
      ['POST', '/lots', { productId: theirs.id, quantity: 1, placeId: pantry }],
      ['PATCH', `/lots/${held.id}`, { updatedAt: held.updatedAt, state: 'open' }],
    ];
    for (const [method, url, payload] of attempts) {
      const res = await call(other, method, url, payload);
      expect([method, url, res.statusCode]).toEqual([method, url, 404]);
    }
    const listed = data<{ items: Product[] }>(await call(other, 'GET', '/products?pageSize=100')).items;
    expect(listed.map((row) => row.id)).not.toContain(item.id);
    expect(await detail(item.id)).toEqual(before);
  });

  it('lets a viewer read, refuses a viewer every write, and an anonymous caller everything', async () => {
    const item = await product();
    const held = await lot(item.id);
    const tool = await asset(item.id);
    expect((await call(viewer, 'GET', '/products')).statusCode).toBe(200);
    expect((await call(viewer, 'GET', `/products/${item.id}`)).statusCode).toBe(200);
    const writes: Array<[Method, string, object?]> = [
      ['POST', '/products', { name: 'No' }],
      ['PATCH', `/products/${item.id}`, { updatedAt: item.updatedAt, name: 'No' }],
      ['POST', `/products/${item.id}/archive`],
      ['POST', `/products/${item.id}/restore`],
      ['POST', '/assets', { productId: item.id }],
      ['PATCH', `/assets/${tool.id}`, { updatedAt: tool.updatedAt, condition: 'broken' }],
      ['POST', `/assets/${tool.id}/archive`],
      ['POST', `/assets/${tool.id}/restore`],
      ['POST', '/lots', { productId: item.id, quantity: 1 }],
      ['PATCH', `/lots/${held.id}`, { updatedAt: held.updatedAt, state: 'open' }],
    ];
    for (const [method, url, payload] of writes) {
      const res = await call(viewer, method, url, payload);
      expect([method, url, res.statusCode]).toEqual([method, url, 403]);
    }
    for (const [method, url] of [['GET', '/products'], ['GET', `/products/${item.id}`], ...writes] as Array<[Method, string]>) {
      const res = await app.inject({ method, url: `/api${url}` });
      expect([method, url, res.statusCode]).toEqual([method, url, 401]);
    }
  });

  it('refuses a link into another household in the database itself', async () => {
    const prisma = app.get(PrismaService);
    const item = await product();
    const held = await lot(item.id);
    const theirs = await made<Product>(other, '/products', { name: 'Invented neighbour thing' });
    const theirOrg = households.orgIds[1];
    const inTheirs = <R>(fn: Parameters<typeof prisma.runInOrg<R>>[1]) => prisma.runInOrg(theirOrg, fn);
    const refused = async (write: Promise<unknown>) => expect(write).rejects.toMatchObject({ code: 'P2003' });

    await refused(inTheirs((tx) => tx.stockLot.create({ data: { orgId: theirOrg, productId: item.id, quantity: 1 } })));
    await refused(inTheirs((tx) => tx.stockLot.create({ data: { orgId: theirOrg, productId: theirs.id, placeId: pantry, quantity: 1 } })));
    await refused(inTheirs((tx) => tx.asset.create({ data: { orgId: theirOrg, productId: item.id } })));
    await refused(inTheirs((tx) => tx.asset.create({ data: { orgId: theirOrg, productId: theirs.id, placeId: pantry } })));
    await refused(inTheirs((tx) => tx.productCode.create({ data: { orgId: theirOrg, productId: item.id, kind: 'qr', code: 'x' } })));
    await refused(inTheirs((tx) => tx.fact.create({ data: { orgId: theirOrg, lotId: held.id, field: 'x', source: 'stated' } })));
    // And the rows themselves are invisible outside their household.
    expect(await prisma.product.count({ where: { id: item.id } })).toBe(0);
    expect(await inTheirs((tx) => tx.stockLot.count({ where: { id: held.id } }))).toBe(0);
  });

  it('holds the checks in the database: no negative amount, and a fact about exactly one record', async () => {
    const prisma = app.get(PrismaService);
    const orgId = households.orgIds[0];
    const item = await product();
    const held = await lot(item.id);
    const inOurs = <R>(fn: Parameters<typeof prisma.runInOrg<R>>[1]) => prisma.runInOrg(orgId, fn);
    await expect(inOurs((tx) => tx.stockLot.update({ where: { id: held.id }, data: { quantity: -1 } }))).rejects.toThrow();
    for (const subject of [{}, { productId: item.id, lotId: held.id }]) {
      await expect(inOurs((tx) => tx.fact.create({ data: { orgId, ...subject, field: 'y', source: 'stated' } }))).rejects.toThrow();
    }
  });

  it('writes no item name or serial number to a log', async () => {
    const output: string[] = [];
    const capture = (chunk: unknown) => (output.push(String(chunk)), true);
    const spies = [
      jest.spyOn(process.stdout, 'write').mockImplementation(capture),
      jest.spyOn(process.stderr, 'write').mockImplementation(capture),
      ...(['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
        jest.spyOn(console, level).mockImplementation((...args) => void output.push(args.map(String).join(' '))),
      ),
    ];
    try {
      new Logger('probe').warn('capture works');
      const name = 'Zanzibar-name-never-logged';
      const serialNumber = 'SERIAL-NEVER-LOGGED';
      const item = await product({ name, codes: [{ kind: 'qr', code: 'logged-check' }] });
      const tool = await asset(item.id, { name, serialNumber });
      await lot(item.id);
      // The refusals too: they pass through the exception filter.
      await call(home, 'POST', '/products', { name, codes: [{ kind: 'qr', code: 'logged-check' }] });
      await call(home, 'POST', `/products/${item.id}/archive`);
      await call(home, 'PATCH', `/assets/${tool.id}`, { updatedAt: '2000-01-01T00:00:00.000Z', serialNumber });
      await call(home, 'POST', '/assets', { productId: item.id, serialNumber, quantity: 2 });
      await call(viewer, 'POST', '/products', { name });
    } finally {
      spies.forEach((spy) => spy.mockRestore());
    }
    const logged = output.join('\n');
    expect(logged).toContain('capture works');
    expect(logged).not.toContain('Zanzibar-name-never-logged');
    expect(logged).not.toContain('SERIAL-NEVER-LOGGED');
  });
});
