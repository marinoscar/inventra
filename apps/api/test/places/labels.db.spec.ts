// Place labels on real PostgreSQL: what a scanned code opens, and for whom.
// Multi-organization mode, to have two households.
import type { NestFastifyApplication } from '@nestjs/platform-fastify';

process.env.TENANCY_MODE = 'multi';

import { createApp } from '../../src/main';
import { call, data, createHouseholds, type Households } from './households';

let app: NestFastifyApplication;
let households: Households;
let propertyId: string;

beforeAll(async () => {
  app = await createApp();
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  households = await createHouseholds(app);
  const res = await call(app, households.home, 'POST', '/properties', { name: 'Hillside house', kind: 'home' });
  propertyId = data<{ id: string }>(res).id;
});

afterAll(async () => {
  await households?.remove();
  await app?.close();
});

interface Labelled {
  id: string;
  labelCode: string;
}

async function place(name: string): Promise<Labelled> {
  const res = await call(app, households.home, 'POST', '/places', { propertyId, name, kind: 'container' });
  expect(res.statusCode).toBe(201);
  return data<Labelled>(res);
}

const open = (token: string, code: string) => call(app, token, 'GET', `/places/by-label/${code}`);

describe('place labels', () => {
  it('opens the place its code names, for anyone in the household who may read', async () => {
    const box = await place('Box');
    for (const token of [households.home, households.viewer]) {
      const res = await open(token, box.labelCode);
      expect(res.statusCode).toBe(200);
      expect(data(res)).toEqual({ id: box.id, propertyId });
    }
  });

  it('answers another household exactly as it answers a made-up code', async () => {
    const box = await place('Tin');
    const theirs = await open(households.other, box.labelCode);
    const madeUp = await open(households.other, '2222222222222222');
    expect(theirs.statusCode).toBe(404);
    expect(madeUp.statusCode).toBe(404);
    expect(theirs.json()).toMatchObject({ code: (madeUp.json() as { code: string }).code, message: 'Place not found' });
    expect((await call(app, households.other, 'POST', `/places/${box.id}/label`)).statusCode).toBe(404);
    expect((await open(households.home, box.labelCode)).statusCode).toBe(200);
  });

  it('answers 404 to anything that cannot be a code', async () => {
    for (const bad of ['short', 'x'.repeat(40), '%00'.repeat(16)]) {
      expect((await open(households.home, bad)).statusCode).toBe(404);
    }
  });

  it('replaces a label: the old code stops working and the new one opens the place', async () => {
    const box = await place('Crate');
    const replaced = await call(app, households.home, 'POST', `/places/${box.id}/label`);
    expect(replaced.statusCode).toBe(200);
    const { labelCode } = data<Labelled>(replaced);
    expect(labelCode).not.toBe(box.labelCode);
    expect((await open(households.home, box.labelCode)).statusCode).toBe(404);
    expect(data(await open(households.home, labelCode))).toMatchObject({ id: box.id });
  });

  it('refuses a viewer a new code, and an anonymous caller anything', async () => {
    const box = await place('Bin');
    expect((await call(app, households.viewer, 'POST', `/places/${box.id}/label`)).statusCode).toBe(403);
    expect((await app.inject({ method: 'GET', url: `/api/places/by-label/${box.labelCode}` })).statusCode).toBe(401);
  });
});
