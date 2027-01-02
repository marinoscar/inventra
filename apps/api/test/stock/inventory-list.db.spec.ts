// The inventory list on real PostgreSQL, as an ordinary role, so row-level
// security is in force. Multi-organization mode, to have two households.
import { Logger } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';

process.env.TENANCY_MODE = 'multi';

import type { InventoryRow } from '../../src/domain/stock/inventory.service';
import { createApp } from '../../src/main';
import { call as request, createHouseholds, data, type Households, type Method } from '../places/households';

let app: NestFastifyApplication;
let households: Households;
let home: string;
let other: string;
let viewer: string;
let house: string;
let cabin: string;
let pantry: string;
let shelf: string;
let closet: string;

interface Listing {
  items: InventoryRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

const call = (token: string, method: Method, url: string, payload?: object) => request(app, token, method, url, payload);

async function made(url: string, payload: object, token = home): Promise<{ id: string; updatedAt: string }> {
  const res = await call(token, 'POST', url, payload);
  expect([url, res.statusCode]).toEqual([url, 201]);
  return data<{ id: string; updatedAt: string }>(res);
}
const product = async (name: string, extra: object = {}) => (await made('/products', { name, ...extra })).id;
const lot = (productId: string, extra: object = {}) => made('/lots', { productId, quantity: 1, ...extra });
const asset = (productId: string, extra: object = {}) => made('/assets', { productId, ...extra });
const property = async (name: string) => (await made('/properties', { name, kind: 'home' })).id;
const place = async (propertyId: string, name: string, parentId: string | null = null) =>
  (await made('/places', { propertyId, parentId, name, kind: 'room' })).id;

async function list(query = '', token = home): Promise<Listing> {
  const res = await call(token, 'GET', `/inventory?${query}`);
  expect([query, res.statusCode]).toEqual([query, 200]);
  return data<Listing>(res);
}
const names = async (query = '') => (await list(query)).items.map((row) => row.name);
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

beforeAll(async () => {
  jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  app = await createApp();
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  households = await createHouseholds(app);
  ({ home, viewer, other } = households);

  house = await property('Hillside house');
  cabin = await property('Lake cabin');
  pantry = await place(house, 'Pantry');
  shelf = await place(house, 'Top shelf', pantry);
  closet = await place(cabin, 'Closet');

  // Two lots in two places, fewer than wanted, one expired.
  const batteries = await product('AA batteries', { categoryId: 'batteries', unit: 'each', keepAtLeast: 8 });
  await lot(batteries, { placeId: shelf, quantity: 2, expiresOn: day(-3), checked: true });
  await lot(batteries, { placeId: closet, quantity: 1, expiresOn: day(400) });
  // Held without a place.
  await lot(await product('Brass screws'), { quantity: 40 });
  // Expires soon.
  await lot(await product('Caulk tube', { categoryId: 'supplies' }), { placeId: pantry, quantity: 2, expiresOn: day(10) });
  // One placed asset with its own name, one without a place, of one product.
  const drill = await product('Cordless drill', { categoryId: 'tools' });
  await asset(drill, { placeId: pantry });
  await asset(drill, { name: 'Old drill' });
  // Known, but nothing held.
  await product('Dust bags', { keepAtLeast: 1 });
  // Archived.
  const gone = await product('Empty tin');
  await call(home, 'POST', `/products/${gone}/archive`);
  const sold = await product('Sold heater');
  const heater = await asset(sold, { placeId: closet });
  await call(home, 'POST', `/assets/${heater.id}/archive`);
});

afterAll(async () => {
  await households?.remove();
  await app?.close();
});

describe('GET /api/inventory', () => {
  it('has a row for each product held and each asset, with totals and places', async () => {
    const all = await list();
    expect(all).toMatchObject({ total: 6, page: 1, pageSize: 20, totalPages: 1 });
    expect(all.items.map((row) => [row.name, row.kind, row.totalQuantity, row.low])).toEqual([
      ['AA batteries', 'stock', 3, true],
      ['Brass screws', 'stock', 40, false],
      ['Caulk tube', 'stock', 2, false],
      ['Cordless drill', 'asset', 1, false],
      ['Dust bags', 'stock', 0, true],
      ['Old drill', 'asset', 1, false],
    ]);
    const batteries = all.items[0]!;
    expect(Object.keys(batteries).sort()).toEqual(
      [
        'assetId',
        'category',
        'kind',
        'lastConfirmedAt',
        'low',
        'name',
        'nextExpiry',
        'picture',
        'places',
        'productId',
        'totalQuantity',
        'unit',
        'unplacedQuantity',
      ].sort(),
    );
    expect(batteries).toMatchObject({ assetId: null, category: 'batteries', unit: 'each', nextExpiry: day(-3) });
    expect(batteries.lastConfirmedAt).not.toBeNull();
    expect(batteries.places).toEqual([
      { id: shelf, path: ['Hillside house', 'Pantry', 'Top shelf'], quantity: 2 },
      { id: closet, path: ['Lake cabin', 'Closet'], quantity: 1 },
    ]);
    expect(all.items[3]!.assetId).not.toBeNull();
    expect(all.items[3]!.places).toEqual([{ id: pantry, path: ['Hillside house', 'Pantry'], quantity: 1 }]);
    expect(all.items[5]!.places).toEqual([]);
  });

  it.each([
    ['kind=asset', ['Cordless drill', 'Old drill']],
    ['kind=stock', ['AA batteries', 'Brass screws', 'Caulk tube', 'Dust bags']],
    ['category=tools', ['Cordless drill', 'Old drill']],
    ['category=food', []],
    ['noPlace=true', ['Brass screws', 'Old drill']],
    ['low=true', ['AA batteries', 'Dust bags']],
    ['expiringWithinDays=0', ['AA batteries']],
    ['expiringWithinDays=30', ['AA batteries', 'Caulk tube']],
    ['archived=true', ['Empty tin', 'Sold heater']],
    ['q=DRILL', ['Cordless drill', 'Old drill']],
    ['q=%25', []],
    ['q=_', []],
    // Found by the search service: a trait, a typing mistake, and the archived ones.
    ['q=tools', ['Cordless drill', 'Old drill']],
    ['q=dril', ['Cordless drill', 'Old drill']],
    ['q=tools&noPlace=true', ['Old drill']],
    ['q=heatr&archived=true', ['Sold heater']],
    ['q=drill&noPlace=true', ['Old drill']],
    ['kind=stock&low=true&q=aa', ['AA batteries']],
  ])('filters by %s', async (query, expected) => {
    expect(await names(query)).toEqual(expected);
  });

  it('includes what is in the places inside a place, and a whole property', async () => {
    expect(await names(`placeId=${pantry}`)).toEqual(['AA batteries', 'Caulk tube', 'Cordless drill']);
    expect(await names(`placeId=${shelf}`)).toEqual(['AA batteries']);
    expect(await names(`propertyId=${house}`)).toEqual(['AA batteries', 'Caulk tube', 'Cordless drill']);
    expect(await names(`propertyId=${cabin}`)).toEqual(['AA batteries']);
    expect(await names(`propertyId=${cabin}&placeId=${pantry}`)).toEqual([]);
  });

  it('sorts both ways, rows without a value last', async () => {
    expect((await names('sort=-name'))[0]).toBe('Old drill');
    expect((await names('sort=-quantity')).slice(0, 2)).toEqual(['Brass screws', 'AA batteries']);
    expect((await names('sort=expiry')).slice(0, 2)).toEqual(['AA batteries', 'Caulk tube']);
    expect((await names('sort=-expiry')).slice(0, 2)).toEqual(['Caulk tube', 'AA batteries']);
    expect((await names('sort=lastConfirmed'))[0]).toBe('AA batteries');
    expect((await names('sort=kind')).slice(0, 2)).toEqual(['Cordless drill', 'Old drill']);
  });

  it('sorts by when a thing was added', async () => {
    const newest = await names('sort=-added');
    expect(newest.at(-1)).toBe('AA batteries');
    expect((await names('sort=added'))[0]).toBe('AA batteries');
  });

  it('pages, and counts a page past the end', async () => {
    const pages = [await list('pageSize=4'), await list('pageSize=4&page=2')];
    expect(pages.map((each) => [each.total, each.totalPages, each.items.length])).toEqual([
      [6, 2, 4],
      [6, 2, 2],
    ]);
    expect(pages.flatMap((each) => each.items.map((row) => row.name))).toEqual(await names());
    expect(await list('pageSize=4&page=9')).toMatchObject({ items: [], total: 6, page: 9 });
  });

  it('refuses a bad query', async () => {
    for (const query of ['sort=price', 'pageSize=101', 'page=0', 'kind=food', 'placeId=x', 'noPlace=yes', 'expiringWithinDays=-1']) {
      expect([query, (await call(home, 'GET', `/inventory?${query}`)).statusCode]).toEqual([query, 400]);
    }
  });

  it("shows a household only its own things, even when it asks for another's place", async () => {
    expect(await list('', other)).toMatchObject({ items: [], total: 0, totalPages: 0 });
    for (const query of [`placeId=${pantry}`, `propertyId=${house}`, 'q=drill', 'archived=true']) {
      expect((await list(query, other)).total).toBe(0);
    }
    expect((await list('', viewer)).total).toBe(6);
  });

  it('says how much of each row has no place', async () => {
    const amounts = (await list()).items.map((row) => [row.name, row.unplacedQuantity]);
    expect(amounts).toEqual([
      ['AA batteries', 0],
      ['Brass screws', 40],
      ['Caulk tube', 0],
      ['Cordless drill', 0],
      ['Dust bags', 0],
      ['Old drill', 1],
    ]);
    // Partly placed: both the place and the rest are told apart. Another household keeps the shared list unchanged.
    const glue = await made('/products', { name: 'Glue sticks' }, other);
    const garage = (await made('/properties', { name: 'Annex', kind: 'home' }, other)).id;
    const shed = (await made('/places', { propertyId: garage, parentId: null, name: 'Shed', kind: 'room' }, other)).id;
    await made('/lots', { productId: glue.id, quantity: 2, placeId: shed }, other);
    await made('/lots', { productId: glue.id, quantity: 5 }, other);
    const [row] = (await list('q=glue', other)).items;
    expect(row).toMatchObject({ totalQuantity: 7, unplacedQuantity: 5, places: [{ id: shed, quantity: 2 }] });
  });
});
