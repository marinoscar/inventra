// The category registry through the booted app: `GET /api/categories`, and the
// products routes that check attributes against it.
import type { NestFastifyApplication } from '@nestjs/platform-fastify';

process.env.TENANCY_MODE = 'multi';

import { CATEGORIES } from '@app/shared';

import { createApp } from '../../src/main';
import { call, createHouseholds, data, type Households } from '../places/households';

let app: NestFastifyApplication;
let households: Households;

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

describe('GET /api/categories', () => {
  it('returns the shared definitions to anyone who may read the inventory', async () => {
    for (const token of [households.home, households.viewer]) {
      const res = await call(app, token, 'GET', '/categories');
      expect(res.statusCode).toBe(200);
      expect(data(res)).toEqual(JSON.parse(JSON.stringify(CATEGORIES)));
    }
  });

  it('needs a signed-in person', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/categories' })).statusCode).toBe(401);
  });
});

describe('a product and its category', () => {
  interface Product {
    id: string;
    updatedAt: string;
    categoryId: string | null;
    categoryVersion: number | null;
    attributes: Record<string, unknown>;
  }
  const send = (method: 'POST' | 'PATCH' | 'GET', url: string, payload?: object) => call(app, households.home, method, url, payload);
  const fields = (res: { json: () => unknown }) =>
    (res.json() as { details: { issues: Array<{ path: string }> } }).details.issues.map((issue) => issue.path);
  const refused = async (method: 'POST' | 'PATCH', url: string, payload: object, ...paths: string[]) => {
    const res = await send(method, url, payload);
    expect([res.statusCode, fields(res)]).toEqual([400, paths]);
  };
  async function made(payload: object): Promise<Product> {
    const res = await send('POST', '/products', { name: 'Invented bulb', ...payload });
    expect(res.statusCode).toBe(201);
    return data<Product>(res);
  }

  it('refuses a bad attribute on POST, naming the field', async () => {
    const name = 'Invented refused';
    await refused('POST', '/products', { name, categoryId: 'lighting', attributes: { base: 'E99' } }, 'attributes.base');
    await refused('POST', '/products', { name, categoryId: 'lighting', attributes: { voltage: 120 } }, 'attributes.voltage');
    await refused('POST', '/products', { name, categoryId: 'food' }, 'categoryId');
    await refused('POST', '/products', { name, attributes: { base: 'E26' } }, 'attributes.base');
    await refused('POST', '/products', { name, extraDetails: [{ label: 'a'.repeat(61), value: 'b' }] }, 'extraDetails.0.label');
  });

  it('stores checked attributes with their version, and refuses a bad PATCH', async () => {
    const item = await made({ categoryId: 'lighting', attributes: { base: 'E26', power: 8, shape: null } });
    expect(item).toMatchObject({ categoryVersion: 1, attributes: { base: 'E26', power: 8 } });
    const url = `/products/${item.id}`;
    const { updatedAt } = item;
    await refused('PATCH', url, { updatedAt, attributes: { power: 'eight' } }, 'attributes.power');
    // A change of category alone checks what is stored.
    await refused('PATCH', url, { updatedAt, categoryId: 'tools' }, 'attributes.base', 'attributes.power');
    await refused('PATCH', url, { updatedAt, categoryId: null }, 'attributes.base', 'attributes.power');
    expect(data<Product>(await send('GET', url))).toMatchObject({ updatedAt, categoryId: 'lighting', attributes: { base: 'E26', power: 8 } });

    const cleared = await send('PATCH', url, { updatedAt, categoryId: null, attributes: {} });
    expect(cleared.statusCode).toBe(200);
    expect(data<Product>(cleared)).toMatchObject({ categoryId: null, categoryVersion: null, attributes: {} });
  });
});
