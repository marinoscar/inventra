// Stock alerts on real PostgreSQL, as an ordinary role, so row-level security
// is in force. The clock is passed in; the job itself is run by hand.
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { NotificationsService } from '@marinoscar/platform-api/notifications';
import { randomUUID } from 'node:crypto';

process.env.TENANCY_MODE = 'multi';

import { StockAlertsHandler } from '../../src/domain/alerts/alerts.job';
import { AlertsService } from '../../src/domain/alerts/alerts.service';
import { createApp } from '../../src/main';
import { PrismaSystemService } from '../../src/prisma/prisma-system.service';
import { call, createHouseholds, data, type Households } from '../places/households';

let app: NestFastifyApplication;
let households: Households;
let alerts: AlertsService;
let home: string;
let other: string;
let orgId: string;
let place: string;

const NOON = (date: string) => new Date(`${date}T12:00:00Z`);
interface Alert {
  id: string;
  kind: string;
  name: string;
  quantity: number;
  place: string | null;
}

const post = async <T = { id: string }>(url: string, payload: object, token = home): Promise<T> => {
  const res = await app.inject({ method: 'POST', url: `/api${url}`, headers: { authorization: `Bearer ${token}`, 'idempotency-key': randomUUID() }, payload });
  expect([url, res.statusCode, res.statusCode === 201 ? '' : res.body]).toEqual([url, 201, '']);
  return data<T>(res);
};
const list = async (token = home) => data<{ items: Alert[] }>(await call(app, token, 'GET', '/alerts')).items;
const stock = async (name: string, quantity: number, extra: object = {}, product: object = {}) => {
  const { id } = await post('/products', { name, ...product });
  const received = await post<{ lots: Array<{ id: string }> }>('/movements/receive', { productId: id, quantity, placeId: place, ...extra });
  return { id, lotId: received.lots[0]!.id };
};

beforeAll(async () => {
  app = await createApp();
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  households = await createHouseholds(app);
  ({ home, other } = households);
  orgId = households.orgIds[0];
  alerts = app.get(AlertsService, { strict: false });
  const property = await post('/properties', { name: 'Hillside house', kind: 'home', timeZone: 'America/New_York' });
  place = (await post('/places', { propertyId: property.id, parentId: null, name: 'Pantry', kind: 'room' })).id;
});

afterAll(async () => {
  await households?.remove();
  await app?.close();
});

describe('stock alerts', () => {
  let flour: { id: string; lotId: string };
  let batteries: { id: string; lotId: string };

  it('opens one alert per thing, once, from 8:00 in the property zone', async () => {
    flour = await stock('Invented flour', 1, { expiresOn: '2026-03-09' });
    batteries = await stock('Invented batteries', 3, {}, { keepAtLeast: 8 });

    // 07:00 in New York.
    expect(await alerts.run(orgId, NOON('2026-03-04'))).toMatchObject({ expiring: [], low: [] });
    const first = await alerts.run(orgId, new Date('2026-03-04T13:00:00Z'));
    expect(first).toMatchObject({ expiring: ['Invented flour'], low: ['Invented batteries'] });
    // The same hour again, and the next day: nothing new.
    expect(await alerts.run(orgId, new Date('2026-03-04T13:00:00Z'))).toMatchObject({ expiring: [], low: [] });
    expect(await alerts.run(orgId, new Date('2026-03-05T14:00:00Z'))).toMatchObject({ expiring: [], low: [] });

    const open = await list();
    expect(open).toHaveLength(2);
    expect(open).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'expiring', name: 'Invented flour', quantity: 1, place: 'Pantry' }),
      expect.objectContaining({ kind: 'low', name: 'Invented batteries', quantity: 3 }),
    ]));
  });

  it('tells again on the day and once expired, replacing the earlier stage', async () => {
    // The day itself; 08:00 is 12:00 UTC after the clock change.
    expect((await alerts.run(orgId, NOON('2026-03-09'))).expiring).toEqual(['Invented flour']);
    expect((await list()).filter((a) => a.name === 'Invented flour').map((a) => a.kind)).toEqual(['expiring']);
    expect((await alerts.run(orgId, NOON('2026-03-10'))).expiring).toEqual(['Invented flour']);
    expect((await list()).filter((a) => a.name === 'Invented flour').map((a) => a.kind)).toEqual(['expired']);
  });

  it('keeps households apart, and lets a contributor dismiss', async () => {
    expect(await list(other)).toEqual([]);
    await alerts.run(households.orgIds[1], NOON('2026-03-11'));
    const expired = (await list()).find((a) => a.kind === 'expired')!;
    expect((await call(app, other, 'POST', `/alerts/${expired.id}/dismiss`)).statusCode).toBe(404);
    expect((await call(app, households.viewer, 'POST', `/alerts/${expired.id}/dismiss`)).statusCode).toBe(403);
    expect((await call(app, home, 'POST', `/alerts/${expired.id}/dismiss`)).statusCode).toBe(204);
    expect((await alerts.run(orgId, NOON('2026-03-12'))).expiring).toEqual([]);
    expect((await list()).map((a) => a.kind)).toEqual(['low']);
  });

  it('closes what is used up, restocked or moved to another date', async () => {
    await post('/movements/receive', { productId: batteries.id, quantity: 10, placeId: place });
    expect(await list()).toEqual([]);
    const milk = await stock('Invented milk', 1, { expiresOn: '2026-03-14' });
    expect((await alerts.run(orgId, NOON('2026-03-13'))).expiring).toEqual(['Invented milk']);
    const { updatedAt } = data<{ updatedAt: string }>(await call(app, home, 'GET', `/lots/${milk.lotId}`));
    expect((await call(app, home, 'PATCH', `/lots/${milk.lotId}`, { updatedAt, expiresOn: '2026-06-01' })).statusCode).toBe(200);
    expect(await list()).toEqual([]);
    await alerts.run(orgId, NOON('2026-03-13'));
    await post('/movements/use', { lotId: flour.lotId, quantity: 1 });
    await alerts.run(orgId, NOON('2026-03-13'));
    const rows = await app.get(PrismaSystemService).runAsSystem('migration-tooling', (tx) => tx.stockAlert.findMany({ where: { orgId, resolvedAt: null } }));
    expect(rows).toEqual([]);
  });

  it('does not tell again about a split lot, and keeps it dismissed', async () => {
    const rice = await stock('Invented rice', 4, { expiresOn: '2026-04-10' });
    const shelf = (await post('/places', { propertyId: (await post('/properties', { name: 'Lake cabin', kind: 'home', timeZone: 'America/New_York' })).id, parentId: null, name: 'Shelf', kind: 'room' })).id;
    const move = (lotId: string, quantity: number) => post<{ lots: Array<{ id: string }> }>('/movements/move', { lotId, quantity, toPlaceId: shelf });
    const rows = async () => (await list()).filter((a) => a.name === 'Invented rice');
    expect((await alerts.run(orgId, NOON('2026-04-05'))).expiring).toEqual(['Invented rice']);

    await move(rice.lotId, 1);
    expect((await alerts.run(orgId, NOON('2026-04-06'))).expiring).toEqual([]);
    expect((await rows()).map((a) => a.place).sort()).toEqual(['Pantry', 'Shelf']);

    for (const alert of await rows()) await call(app, home, 'POST', `/alerts/${alert.id}/dismiss`);
    await move(rice.lotId, 1);
    expect((await alerts.run(orgId, NOON('2026-04-07'))).expiring).toEqual([]);
    expect(await rows()).toEqual([]);
  });

  it('carries the dismissal when the source lot empties before the run', async () => {
    const oats = await stock('Invented oats', 2, { expiresOn: '2026-05-10' });
    const property = await post('/properties', { name: 'Town flat', kind: 'home', timeZone: 'America/New_York' });
    const shelf = (await post('/places', { propertyId: property.id, parentId: null, name: 'Cupboard', kind: 'room' })).id;
    expect((await alerts.run(orgId, NOON('2026-05-05'))).expiring).toContain('Invented oats');
    const alert = (await list()).find((a) => a.name === 'Invented oats')!;
    await call(app, home, 'POST', `/alerts/${alert.id}/dismiss`);

    await post('/movements/move', { lotId: oats.lotId, quantity: 1, toPlaceId: shelf });
    await post('/movements/use', { lotId: oats.lotId, quantity: 1 });
    // Before the hour, so only the closing happens; then the day's check.
    await alerts.run(orgId, new Date('2026-05-06T06:00:00Z'));
    expect((await alerts.run(orgId, NOON('2026-05-06'))).expiring).not.toContain('Invented oats');
    expect((await list()).filter((a) => a.name === 'Invented oats')).toEqual([]);
  });

  it('tells a stage once for a product and date, across time zones', async () => {
    const property = await post('/properties', { name: 'Far bach', kind: 'home', timeZone: 'Pacific/Auckland' });
    const shelf = (await post('/places', { propertyId: property.id, parentId: null, name: 'Bench', kind: 'room' })).id;
    const tea = await stock('Invented tea', 2, { expiresOn: '2026-06-10' });
    await post('/movements/move', { lotId: tea.lotId, quantity: 1, toPlaceId: shelf });
    expect((await alerts.run(orgId, NOON('2026-06-05'))).expiring).toContain('Invented tea');
    // June 10 has begun in Auckland, not yet in New York.
    expect((await alerts.run(orgId, new Date('2026-06-09T21:00:00Z'))).expiring).toContain('Invented tea');
    expect((await alerts.run(orgId, NOON('2026-06-10'))).expiring).not.toContain('Invented tea');
  });

  it('sends one message per person, naming five, and honours a channel turned off', async () => {
    for (let n = 1; n <= 7; n += 1) await post('/products', { name: `Invented jar ${n}`, keepAtLeast: 2 });
    // The viewer turns the bell off; the owner keeps it.
    const off = await call(app, households.viewer, 'PATCH', '/user-settings', { notifications: { browser: { 'inventory.low': false } } });
    expect(off.statusCode).toBe(200);
    const sent = jest.spyOn(app.get(NotificationsService, { strict: false }), 'notifyNow');
    const job = { id: randomUUID(), payload: { orgId } } as never;
    const run = jest.spyOn(alerts, 'run').mockResolvedValueOnce({ expiring: [], low: ['1', '2', '3', '4', '5', '6', '7'].map((n) => `Invented jar ${n}`), days: 7 });
    await app.get(StockAlertsHandler, { strict: false }).process(job);
    run.mockRestore();
    expect(sent).toHaveBeenCalledTimes(2);
    expect(sent.mock.calls[0]![2]).toMatchObject({ names: expect.arrayContaining(['Invented jar 1']), more: 2 });

    const inbox = async (token: string) =>
      (await app.get(PrismaSystemService).runAsSystem('migration-tooling', async (tx) => {
        const email = JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString()) as { sub: string };
        return tx.notification.findMany({ where: { userId: email.sub, eventKey: 'inventory.low' } });
      })).length;
    expect(await inbox(home)).toBe(1);
    expect(await inbox(households.viewer)).toBe(0);
    sent.mockRestore();
  });

  it('does not repeat an alert whose message failed', async () => {
    const send = jest.spyOn(app.get(NotificationsService, { strict: false }), 'notifyNow').mockRejectedValue(new Error('no mail'));
    const job = { id: randomUUID(), payload: { orgId } } as never;
    const handler = app.get(StockAlertsHandler, { strict: false });
    await expect(handler.process(job)).resolves.toBeUndefined();
    send.mockClear();
    await handler.process(job);
    expect(send).not.toHaveBeenCalled();
    send.mockRestore();
  });
});
