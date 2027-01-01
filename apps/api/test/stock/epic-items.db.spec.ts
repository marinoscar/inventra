// Epic #3, "Done when": a person adds a drill as an asset and bulbs as stock by
// hand, then edits and archives both. Through HTTP only, on real PostgreSQL.
import type { NestFastifyApplication } from '@nestjs/platform-fastify';

process.env.TENANCY_MODE = 'multi';

import type { InventoryRow } from '../../src/domain/stock/inventory.service';
import { createApp } from '../../src/main';
import { call as request, createHouseholds, data, type Households, type Method } from '../places/households';

let app: NestFastifyApplication;
let households: Households;

const call = (method: Method, url: string, payload?: object) => request(app, households.home, method, url, payload);

async function ok<T>(method: Method, url: string, payload?: object): Promise<T> {
  const res = await call(method, url, payload);
  expect([method, url, res.statusCode < 300]).toEqual([method, url, true]);
  return data<T>(res);
}
const listed = async (query = '') =>
  (await ok<{ items: InventoryRow[] }>('GET', `/inventory?${query}`)).items.map((row) => [row.name, row.kind, row.totalQuantity]);

beforeAll(async () => {
  app = await createApp();
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  households = await createHouseholds(app);
});

afterAll(async () => {
  await households?.remove();
  await app?.close();
});

it('adds, edits, archives and restores a drill and bulbs', async () => {
  const drill = await ok<{ productId: string; assetId: string }>('POST', '/inventory/items', {
    kind: 'asset',
    name: 'Invented drill',
    categoryId: 'tools',
  });
  const bulbs = await ok<{ productId: string }>('POST', '/inventory/items', {
    kind: 'stock',
    name: 'Invented bulbs',
    categoryId: 'lighting',
    quantity: 4,
  });
  expect(await listed()).toEqual([
    ['Invented bulbs', 'stock', 4],
    ['Invented drill', 'asset', 1],
  ]);

  const product = await ok<{ updatedAt: string }>('GET', `/products/${bulbs.productId}`);
  await ok('PATCH', `/products/${bulbs.productId}`, { updatedAt: product.updatedAt, name: 'Invented warm bulbs' });
  const asset = await ok<{ updatedAt: string }>('GET', `/assets/${drill.assetId}`);
  await ok('PATCH', `/assets/${drill.assetId}`, { updatedAt: asset.updatedAt, serialNumber: 'SN-INVENTED-3' });
  expect((await ok<{ serialNumber: string }>('GET', `/assets/${drill.assetId}`)).serialNumber).toBe('SN-INVENTED-3');

  await ok('POST', `/assets/${drill.assetId}/archive`);
  await ok('POST', `/products/${bulbs.productId}/archive?keepStock=true`);
  // Neither is left behind, and the drill's product is not a row of 0.
  expect(await listed()).toEqual([]);
  expect(await listed('archived=true')).toEqual([
    ['Invented drill', 'asset', 1],
    ['Invented warm bulbs', 'stock', 4],
  ]);

  await ok('POST', `/assets/${drill.assetId}/restore`);
  await ok('POST', `/products/${bulbs.productId}/restore`);
  expect(await listed()).toEqual([
    ['Invented drill', 'asset', 1],
    ['Invented warm bulbs', 'stock', 4],
  ]);
  expect(await listed('archived=true')).toEqual([]);
});
