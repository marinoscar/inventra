// Adding by hand (`POST /api/inventory/items`) on real PostgreSQL, as an
// ordinary role, so row-level security is in force. Multi-organization mode.
import type { NestFastifyApplication } from '@nestjs/platform-fastify';

process.env.TENANCY_MODE = 'multi';

import { createApp } from '../../src/main';
import { call as request, createHouseholds, data, type Households, type Method } from '../places/households';

let app: NestFastifyApplication;
let households: Households;
let home: string;
let other: string;
let viewer: string;
let pantry: string;

interface Created {
  productId: string;
  lotId: string | null;
  assetId: string | null;
}
interface Product {
  id: string;
  name: string;
  categoryId: string | null;
  keepAtLeast: number | null;
  attributes: Record<string, unknown>;
  archivedAt: string | null;
  totalQuantity: number;
  lots: Array<{ id: string; quantity: number; placeId: string | null; expiresOn: string | null; acquiredOn: string | null }>;
  assets: Array<{ id: string; placeId: string | null; serialNumber: string | null; archivedAt: string | null }>;
  facts: Array<{ field: string; source: string }>;
}

const call = (token: string, method: Method, url: string, payload?: object) => request(app, token, method, url, payload);
const add = (payload: object, token = home) => call(token, 'POST', '/inventory/items', payload);

async function added(payload: object): Promise<Created> {
  const res = await add(payload);
  expect(res.statusCode).toBe(201);
  return data<Created>(res);
}
const detail = async (id: string) => data<Product>(await call(home, 'GET', `/products/${id}`));
const productCount = async () =>
  data<{ total: number }>(await call(home, 'GET', '/products?pageSize=1')).total;
const issuePaths = (res: { json: () => unknown }): string[] =>
  ((res.json() as { details?: { issues?: Array<{ path: string | string[] }> } }).details?.issues ?? []).map(({ path }) =>
    Array.isArray(path) ? path.join('.') : path,
  );

beforeAll(async () => {
  app = await createApp();
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  households = await createHouseholds(app);
  ({ home, viewer, other } = households);
  const hillside = data<{ id: string }>(await call(home, 'POST', '/properties', { name: 'Hillside house', kind: 'home' })).id;
  pantry = data<{ id: string }>(await call(home, 'POST', '/places', { propertyId: hillside, parentId: null, name: 'Pantry', kind: 'room' })).id;
});

afterAll(async () => {
  await households?.remove();
  await app?.close();
});

describe('adding by hand', () => {
  it('creates the product with its first lot', async () => {
    const made = await added({
      kind: 'stock',
      name: 'Invented bulb',
      categoryId: 'lighting',
      attributes: { base: 'E26', power: 8 },
      keepAtLeast: 4,
      quantity: 4,
      placeId: pantry,
      acquiredOn: '2026-12-12',
    });
    expect(made).toMatchObject({ assetId: null });
    const seen = await detail(made.productId);
    expect(seen).toMatchObject({ name: 'Invented bulb', categoryId: 'lighting', keepAtLeast: 4, totalQuantity: 4, assets: [] });
    expect(seen.attributes).toEqual({ base: 'E26', power: 8 });
    expect(seen.lots).toMatchObject([{ id: made.lotId, quantity: 4, placeId: pantry, acquiredOn: '2026-12-12', expiresOn: null }]);
    expect(seen.facts.every((fact) => fact.source === 'stated')).toBe(true);
  });

  it('creates the product with its first asset', async () => {
    const made = await added({ kind: 'asset', name: 'Invented drill', categoryId: 'tools', serialNumber: 'SN-INVENTED-9' });
    const seen = await detail(made.productId);
    expect(seen.lots).toEqual([]);
    expect(seen.assets).toMatchObject([{ id: made.assetId, placeId: null, serialNumber: 'SN-INVENTED-9' }]);
    const asset = await call(home, 'GET', `/assets/${made.assetId}`);
    expect(data<{ productId: string }>(asset).productId).toBe(made.productId);
    expect((await call(other, 'GET', `/assets/${made.assetId}`)).statusCode).toBe(404);
  });

  it('makes the product and the lot together or neither', async () => {
    const before = await productCount();
    const res = await add({ kind: 'stock', name: 'Invented glue', quantity: 1, placeId: '00000000-0000-4000-8000-000000000000' });
    expect(res.statusCode).toBe(404);
    const asset = await add({ kind: 'asset', name: 'Invented saw', placeId: '00000000-0000-4000-8000-000000000000' });
    expect(asset.statusCode).toBe(404);
    expect(await productCount()).toBe(before);
  });

  it('joins an existing product without changing it or making another', async () => {
    const first = await added({ kind: 'stock', name: 'Invented filter', categoryId: 'filters', quantity: 2 });
    const before = await productCount();
    const second = await added({ kind: 'stock', productId: first.productId, quantity: 3, placeId: pantry });
    expect(second.productId).toBe(first.productId);
    expect(await productCount()).toBe(before);
    const seen = await detail(first.productId);
    expect(seen).toMatchObject({ name: 'Invented filter', totalQuantity: 5 });
    expect(seen.lots.map((lot) => lot.quantity)).toEqual([2, 3]);

    const refused = await add({ kind: 'stock', productId: first.productId, quantity: 1, name: 'Another name' });
    expect(refused.statusCode).toBe(400);
    expect(issuePaths(refused)).toEqual(['name']);
  });

  it('names the field it refuses, and writes nothing', async () => {
    const before = await productCount();
    for (const [payload, path] of [
      [{ kind: 'stock', quantity: 1 }, 'name'],
      [{ kind: 'stock', name: 'X' }, 'quantity'],
      [{ kind: 'stock', name: 'X', quantity: 0 }, 'quantity'],
      [{ kind: 'asset', name: 'X', quantity: 2 }, 'quantity'],
      [{ kind: 'asset', name: 'X', expiresOn: '2027-01-01' }, 'expiresOn'],
      [{ kind: 'stock', name: 'X', quantity: 1, serialNumber: 'SN' }, 'serialNumber'],
      [{ kind: 'stock', name: 'X', quantity: 1, categoryId: 'lighting', attributes: { base: 'nope' } }, 'attributes.base'],
    ] as const) {
      const res = await add(payload);
      expect([payload, res.statusCode]).toEqual([payload, 400]);
      expect(issuePaths(res)).toContain(path);
    }
    expect(await productCount()).toBe(before);
  });

  it('is refused to a viewer, and cannot reach another household', async () => {
    const first = await added({ kind: 'stock', name: 'Invented tape', quantity: 1 });
    expect((await add({ kind: 'stock', name: 'X', quantity: 1 }, viewer)).statusCode).toBe(403);
    expect((await add({ kind: 'stock', productId: first.productId, quantity: 1 }, other)).statusCode).toBe(404);
    expect((await add({ kind: 'stock', name: 'X', quantity: 1, placeId: pantry }, other)).statusCode).toBe(404);
    expect((await detail(first.productId)).totalQuantity).toBe(1);
  });

  it('does not restore one thing while its product is archived', async () => {
    const made = await added({ kind: 'asset', name: 'Invented ladder' });
    expect((await call(home, 'POST', `/assets/${made.assetId}/archive`)).statusCode).toBe(200);
    expect((await call(home, 'POST', `/products/${made.productId}/archive`)).statusCode).toBe(200);
    const refused = await call(home, 'POST', `/assets/${made.assetId}/restore`);
    expect(refused.statusCode).toBe(409);
    expect((refused.json() as { code: string }).code).toBe('PRODUCT_ARCHIVED');
    expect((await detail(made.productId)).assets[0]?.archivedAt).not.toBeNull();
    // The order the asset screen uses: the product first.
    expect((await call(home, 'POST', `/products/${made.productId}/restore`)).statusCode).toBe(200);
    expect((await call(home, 'POST', `/assets/${made.assetId}/restore`)).statusCode).toBe(200);
    expect((await detail(made.productId)).assets[0]?.archivedAt).toBeNull();
  });

  it('archives stock only when told to keep it, keeps the lots, and restores', async () => {
    const made = await added({ kind: 'stock', name: 'Invented battery', quantity: 6 });
    expect((await call(home, 'POST', `/products/${made.productId}/archive`)).statusCode).toBe(409);
    expect((await call(home, 'POST', `/products/${made.productId}/archive?keepStock=true`)).statusCode).toBe(200);
    const hidden = await detail(made.productId);
    expect(hidden.archivedAt).not.toBeNull();
    expect(hidden.totalQuantity).toBe(6);
    const listed = data<{ items: Array<{ id: string }> }>(await call(home, 'GET', '/products?pageSize=100')).items;
    expect(listed.map((item) => item.id)).not.toContain(made.productId);
    expect((await add({ kind: 'stock', productId: made.productId, quantity: 1 })).statusCode).toBe(409);
    expect((await call(home, 'POST', `/products/${made.productId}/restore`)).statusCode).toBe(200);
    expect((await detail(made.productId)).archivedAt).toBeNull();
  });
});
