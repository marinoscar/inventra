// 1,000 random commands, undos among them, from a fixed seed on real PostgreSQL: afterwards every
// balance is the sum of its movements, and none is below zero.
import type { NestFastifyApplication } from '@nestjs/platform-fastify';

process.env.TENANCY_MODE = 'multi';

import { createApp } from '../../src/main';
import { call, createHouseholds, data, type Households } from '../places/households';
import { balances, post } from './ledger';

const SEED = 24;
const COMMANDS = 1000;

/** mulberry32: a small seeded generator, so a failure repeats. */
function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Lot {
  id: string;
  quantity: number;
  placeId: string | null;
}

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

it(
  'keeps every balance equal to the sum of its movements',
  async () => {
    const { home, orgIds } = households;
    const made = async (url: string, payload: object) => data<{ id: string }>(await call(app, home, 'POST', url, payload)).id;
    const property = await made('/properties', { name: 'Hillside house', kind: 'home' });
    const places: string[] = [];
    for (const name of ['Attic', 'Garage', 'Pantry']) places.push(await made('/places', { propertyId: property, parentId: null, name, kind: 'room' }));
    const products: string[] = [];
    for (const name of ['Invented bulb', 'Invented filter']) products.push(await made('/products', { name }));

    const next = random(SEED);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
    /** Between 0.001 and a little more than `max`, so some commands ask for too much. */
    const some = (max: number) => (next() < 0.5 ? Math.max(1, Math.ceil(next() * max)) : Math.max(1, Math.round(next() * max * 1200)) / 1000);
    const lots = new Map<string, Lot>();
    const answers = new Map<number, number>();
    const done = new Set<string>();
    const written: string[] = [];

    for (let n = 0; n < COMMANDS; n += 1) {
      // Mostly a lot that holds something, sometimes an emptied one.
      const held = [...lots.values()].filter((row) => row.quantity > 0);
      const lot = lots.size ? pick(held.length && next() < 0.9 ? held : [...lots.values()]) : undefined;
      const command = lot && n > 20 ? pick(['receive', 'use', 'use', 'move', 'move', 'adjust', 'dispose', 'move-all', 'undo', 'undo']) : 'receive';
      // Mostly something recent, which can often still be undone.
      const target = written.length ? pick(next() < 0.7 ? written.slice(-5) : written) : undefined;
      const payload: Record<string, unknown> = {
        receive: { productId: pick(products), placeId: pick([...places, null]), quantity: some(8), ...(next() < 0.3 ? { expiresOn: '2028-01-01' } : {}) },
        use: { lotId: lot?.id, quantity: some((lot?.quantity ?? 0) + 1) },
        move: { lotId: lot?.id, toPlaceId: pick(places), ...(next() < 0.6 ? { quantity: some((lot?.quantity ?? 0) + 1) } : {}) },
        adjust: { lotId: lot?.id, countedQuantity: next() < 0.2 ? 0 : some(10) },
        dispose: { lotId: lot?.id, reason: 'Invented reason', ...(next() < 0.7 ? { quantity: some((lot?.quantity ?? 0) + 1) } : {}) },
        'move-all': { fromPlaceId: pick(places), toPlaceId: pick(places) },
        undo: {},
      }[command]!;

      const res = await post(app, home, command === 'undo' ? `${target}/undo` : command, payload);
      answers.set(res.statusCode, (answers.get(res.statusCode) ?? 0) + 1);
      // 400 only for moving a place into itself.
      if (res.statusCode === 400) expect([command, payload.fromPlaceId]).toEqual(['move-all', payload.toPlaceId]);
      else expect([n, command, [201, 409].includes(res.statusCode)]).toEqual([n, command, true]);
      if (res.statusCode === 201) {
        done.add(command);
        const answer = data<{ movement: { id: string }; lots: Lot[] }>(res);
        written.push(answer.movement.id);
        for (const row of answer.lots) lots.set(row.id, row);
      }
    }

    expect([...done].sort()).toEqual(['adjust', 'dispose', 'move', 'move-all', 'receive', 'undo', 'use']);
    expect(answers.get(201)).toBeGreaterThan(COMMANDS / 2);
    const rows = await balances(app, orgIds[0]);
    expect(rows.length).toBeGreaterThan(20);
    expect(rows.filter((row) => row.quantity < 0 || row.history !== row.quantity || row.last !== row.quantity)).toEqual([]);
    // And what the API last answered for each lot is what the database holds.
    expect(Object.fromEntries(rows.map((row) => [row.id, row.quantity]))).toEqual(
      Object.fromEntries([...lots.values()].map((lot) => [lot.id, lot.quantity])),
    );
  },
  300_000,
);
