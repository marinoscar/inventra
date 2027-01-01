// `GET /api/categories` through the booted app: who may read it and what it says.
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
