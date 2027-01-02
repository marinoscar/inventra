// Text and attribute search on real PostgreSQL, as an ordinary role, so
// row-level security is in force. Multi-organization mode, to have two
// households. Every item is invented.
import { Logger } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';

process.env.TENANCY_MODE = 'multi';

import type { SearchResult } from '../../src/domain/search/search.service';
import { createApp } from '../../src/main';
import { PrismaSystemService } from '../../src/prisma/prisma-system.service';
import { call as request, createHouseholds, data, type Households, type Method } from '../places/households';

let app: NestFastifyApplication;
let households: Households;
let home: string;
let other: string;
let house: string;
let garage: string;
let shelf: string;
let bulb: string;

interface Found {
  items: SearchResult[];
  total: number;
  exactTotal: number;
  understood: { kind: string; value: string }[];
}

const call = (token: string, method: Method, url: string, payload?: object) => request(app, token, method, url, payload);
async function made(url: string, payload: object, token = home): Promise<{ id: string; updatedAt: string }> {
  const res = await call(token, 'POST', url, payload);
  expect([url, res.statusCode, res.statusCode === 201 ? '' : res.body]).toEqual([url, 201, '']);
  return data<{ id: string; updatedAt: string }>(res);
}
async function search(q: string, extra = '', token = home): Promise<Found> {
  const res = await call(token, 'GET', `/search?q=${encodeURIComponent(q)}${extra}`);
  expect([q, res.statusCode]).toEqual([q, 200]);
  return data<Found>(res);
}
const names = async (q: string, extra = '') => (await search(q, extra)).items.map((item) => item.name);

beforeAll(async () => {
  jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  app = await createApp();
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  households = await createHouseholds(app);
  ({ home, other } = households);

  house = (await made('/properties', { name: 'Hillside house', kind: 'home' })).id;
  garage = (await made('/places', { propertyId: house, parentId: null, name: 'Garage', kind: 'room' })).id;
  shelf = (await made('/places', { propertyId: house, parentId: garage, name: 'Shelf B', kind: 'shelf' })).id;

  bulb = (
    await made('/products', {
      name: 'LED bulb, warm white',
      categoryId: 'lighting',
      attributes: { base: 'E26', power: 8 },
      codes: [{ kind: 'upca', code: '012345678905' }],
    })
  ).id;
  await made('/lots', { productId: bulb, quantity: 10, placeId: shelf, acquiredOn: '2025-12-10' });
  const smart = await made('/products', { name: 'Smart bulb', categoryId: 'lighting', attributes: { base: 'E26' } });
  await made('/lots', { productId: smart.id, quantity: 1 });
  const drill = await made('/products', { name: 'Cordless drill', brand: 'Halden', model: 'HD-18', categoryId: 'tools' });
  await made('/assets', { productId: drill.id, placeId: garage });
  await made('/products', { name: 'Hallway lamp', description: 'Takes an E26 bulb up to 60 W' });
  const gone = await made('/products', { name: 'Archived bulb' });
  await call(home, 'POST', `/products/${gone.id}/archive`);
  await made('/products', { name: 'Neighbour bulb' }, other);
});

afterAll(async () => {
  await households?.remove();
  await app?.close();
});

describe('GET /api/search', () => {
  it('finds with one typing mistake, best first, and names what matched', async () => {
    const found = await search('e26 blub');
    expect(found.items.map((item) => [item.name, item.tier])).toEqual([
      ['LED bulb, warm white', 'exact'],
      ['Smart bulb', 'exact'],
      ['Hallway lamp', 'exact'],
    ]);
    expect(found.items[0]).toMatchObject({ totalQuantity: 10, places: [{ id: shelf, quantity: 10 }] });
    expect(found.items[0]!.matchedOn.map((field) => field.label)).toEqual(['Name', 'Base']);
    expect(found.items[1]!.matchedOn.map((field) => field.label)).toEqual(['Name', 'Base']);
  });

  it('finds a trait, a code and a model; some words only are related', async () => {
    expect(await names('8 W')).toEqual(['LED bulb, warm white']);
    expect(await names('012345678905')).toEqual(['LED bulb, warm white']);
    expect(await names('hd18')).toEqual(['Cordless drill']);
    const some = await search('halden zzzz');
    expect(some).toMatchObject({ total: 1, exactTotal: 0, items: [{ name: 'Cordless drill', tier: 'related' }] });
    expect(await names('')).toEqual([]);
  });

  it('finds by a place name, and reads facts as filters', async () => {
    expect((await names('shelf b')).includes('LED bulb, warm white')).toBe(true);
    const inGarage = await search('bulbs in the garage, more than 5, bought in December 2025');
    expect(inGarage.items.map((item) => item.name)).toEqual(['LED bulb, warm white']);
    expect(inGarage.understood.map((each) => [each.kind, each.value])).toEqual([
      ['quantity', 'more than 5'],
      ['date', 'December 2025'],
      ['place', 'Garage'],
    ]);
    expect(await names('in the garage')).toEqual(['Cordless drill', 'LED bulb, warm white']);
    expect(await names('bulb', `&propertyId=${house}&category=lighting`)).toEqual(['LED bulb, warm white']);
    expect(await names('drill', `&placeId=${shelf}`)).toEqual([]);
  });

  it('shows a household only its own things, and hides archived ones', async () => {
    expect(await names('neighbour')).toEqual([]);
    expect((await search('bulb', '', other)).items.map((item) => item.name)).toEqual(['Neighbour bulb']);
    expect(await names('archived')).toEqual([]);
  });

  it('finds a renamed item, and a renamed place, at once', async () => {
    const product = data<{ updatedAt: string }>(await call(home, 'GET', `/products/${bulb}`));
    expect((await call(home, 'PATCH', `/products/${bulb}`, { name: 'Filament lantern', updatedAt: product.updatedAt })).statusCode).toBe(200);
    expect(await names('lantern')).toEqual(['Filament lantern']);

    const place = data<{ updatedAt: string }>(await call(home, 'GET', `/places/${garage}`));
    expect((await call(home, 'PATCH', `/places/${garage}`, { name: 'Workshop', updatedAt: place.updatedAt })).statusCode).toBe(200);
    expect(await names('workshop')).toEqual(['Cordless drill', 'Filament lantern']);
  });

  it('queues a rebuild for a person who may write, and refuses an anonymous one', async () => {
    expect((await call(home, 'POST', '/search/rebuild')).statusCode).toBe(202);
    expect((await call(households.viewer, 'POST', '/search/rebuild')).statusCode).toBe(403);
    expect((await app.inject({ method: 'GET', url: '/api/search?q=bulb' })).statusCode).toBe(401);
  });

  it('answers within 300 ms for 5,000 items', async () => {
    const system = app.get(PrismaSystemService);
    const { orgId } = await system.runAsSystem('migration-tooling', (tx) => tx.property.findUniqueOrThrow({ where: { id: house } }));
    const words = ['hammer', 'bracket', 'gasket', 'switch', 'hose', 'filter', 'clamp', 'valve', 'brush', 'cable'];
    const products = Array.from({ length: 5000 }, (_, i) => ({
      orgId,
      name: `Spare ${words[i % 10]} number ${i}`,
      description: `Invented ${words[(i * 7) % 10]} for the ${words[(i * 3) % 10]}, size ${i % 97} mm`,
    }));
    for (let from = 0; from < products.length; from += 500) {
      await system.runAsSystem('migration-tooling', (tx) => tx.product.createMany({ data: products.slice(from, from + 500) }));
    }
    const time = async (q: string) => {
      const from = performance.now();
      const found = await search(q);
      return { q, total: found.total, ms: Math.round(performance.now() - from) };
    };
    // The first searches after a bulk load write the index; the job does it in one go.
    const written = performance.now();
    for (let left = 5000; left > 0; left -= 200) await search('');
    const indexMs = Math.round(performance.now() - written);
    const timings = [await time('hammer'), await time('spare gasket mm'), await time('hamer'), await time('number 4321')];
    process.stdout.write(`search over 5,000 items: ${JSON.stringify(timings)}; index written in ${indexMs} ms\n`);
    for (const { total, ms } of timings) {
      expect(total).toBeGreaterThan(0);
      expect(ms).toBeLessThan(300);
    }
  }, 120_000);
});
