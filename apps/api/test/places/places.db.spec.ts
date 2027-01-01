// The places context on real PostgreSQL, as an ordinary role, so row-level
// security is in force. Runs in multi-organization mode to have two households.
import type { NestFastifyApplication } from '@nestjs/platform-fastify';

process.env.TENANCY_MODE = 'multi';

import { createApp } from '../../src/main';
import { PrismaService } from '../../src/prisma/prisma.service';
import { PrismaSystemService } from '../../src/prisma/prisma-system.service';

let app: NestFastifyApplication;
const run = `${Date.now()}`;
const orgIds: string[] = [];
const userIds: string[] = [];

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';
interface Place {
  id: string;
  propertyId: string;
  parentId: string | null;
  name: string;
  depth: number;
  path: string[];
  archivedAt: string | null;
  contents: { places: number; lots: number; assets: number };
}

const call = (token: string, method: Method, url: string, payload?: object) =>
  app.inject({ method, url: `/api${url}`, headers: { authorization: `Bearer ${token}` }, ...(payload ? { payload } : {}) });
const data = <T,>(res: { json: () => unknown }): T => (res.json() as { data: T }).data;
const code = (res: { json: () => unknown }): string => (res.json() as { code: string }).code;

/** A person who is a member of one household, signed in. */
async function member(orgId: string, label: string, roleName: 'org_admin' | 'contributor' | 'viewer'): Promise<string> {
  const email = `${label}-${run}@example.test`;
  await app.get(PrismaSystemService).runAsSystem('migration-tooling', async (tx) => {
    const role = await tx.role.findUniqueOrThrow({ where: { name: roleName } });
    const user = await tx.user.create({ data: { email, displayName: label, userSettings: { create: { value: {} } } } });
    await tx.membership.create({ data: { orgId, userId: user.id, roleId: role.id } });
    userIds.push(user.id);
  });
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/test/login',
    payload: { email, role: roleName === 'viewer' ? 'viewer' : 'contributor' },
  });
  expect(res.statusCode).toBe(302);
  return new URL(String(res.headers.location)).searchParams.get('token') as string;
}

async function household(name: string): Promise<string> {
  const org = await app
    .get(PrismaSystemService)
    .runAsSystem('migration-tooling', (tx) => tx.organization.create({ data: { name: `${name} ${run}`, slug: `${name}-${run}` } }));
  orgIds.push(org.id);
  return org.id;
}

let home: string;
let other: string;
let viewer: string;
let hillside: string;
let cabin: string;

async function property(token: string, name: string): Promise<string> {
  const res = await call(token, 'POST', '/properties', { name, kind: 'home' });
  expect(res.statusCode).toBe(201);
  return data<{ id: string }>(res).id;
}

async function place(propertyId: string, name: string, parentId: string | null = null): Promise<Place> {
  const res = await call(home, 'POST', '/places', { propertyId, parentId, name, kind: 'room' });
  expect(res.statusCode).toBe(201);
  return data<Place>(res);
}

const tree = async (propertyId: string, query = '') => data<Place[]>(await call(home, 'GET', `/properties/${propertyId}/places${query}`));

beforeAll(async () => {
  app = await createApp();
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  const ours = await household('ours');
  const theirs = await household('theirs');
  home = await member(ours, 'owner', 'contributor');
  viewer = await member(ours, 'viewer', 'viewer');
  other = await member(theirs, 'neighbour', 'contributor');
  hillside = await property(home, 'Hillside house');
  cabin = await property(home, 'Lake cabin');
});

afterAll(async () => {
  // Deleting a household takes its properties and places with it.
  await app?.get(PrismaSystemService).runAsSystem('migration-tooling', async (tx) => {
    await tx.organization.deleteMany({ where: { id: { in: orgIds } } });
    await tx.user.deleteMany({ where: { id: { in: userIds } } });
  });
  await app?.close();
});

describe('properties and places', () => {
  it('builds a tree three levels deep, with paths and counts', async () => {
    const pantry = await place(hillside, 'Pantry');
    const shelf = await place(hillside, 'Shelf 1', pantry.id);
    const box = await place(hillside, 'Tin box', shelf.id);
    expect(box.path).toEqual(['Pantry', 'Shelf 1', 'Tin box']);
    expect(box.depth).toBe(3);
    const rows = await tree(hillside);
    expect(rows.find((row) => row.id === pantry.id)?.contents).toEqual({ places: 1, lots: 0, assets: 0 });
    const list = data<{ items: Array<{ id: string; placeCount: number }>; total: number }>(await call(home, 'GET', '/properties'));
    expect(list.total).toBe(2);
    expect(list.items.find((row) => row.id === hillside)?.placeCount).toBe(3);
  });

  it('keeps sibling names unique ignoring case, at the top too', async () => {
    await place(cabin, 'Porch');
    const again = await call(home, 'POST', '/places', { propertyId: cabin, name: 'porch', kind: 'outdoor' });
    expect(again.statusCode).toBe(409);
    expect(code(again)).toBe('PLACE_NAME_TAKEN');
    // The same name elsewhere is fine.
    await place(hillside, 'Porch');
  });

  it('refuses a move that would make a cycle, and writes nothing', async () => {
    const top = await place(cabin, 'Loft');
    const below = await place(cabin, 'Chest', top.id);
    const before = await tree(cabin);
    for (const parentId of [top.id, below.id]) {
      const res = await call(home, 'POST', `/places/${top.id}/move`, { parentId });
      expect(res.statusCode).toBe(409);
      expect(code(res)).toBe('PLACE_CYCLE');
    }
    expect(await tree(cabin)).toEqual(before);
  });

  it('moves a branch to another property with everything in it', async () => {
    const shed = await place(hillside, 'Shed');
    const rack = await place(hillside, 'Rack', shed.id);
    const bin = await place(hillside, 'Bin', rack.id);
    const moved = await call(home, 'POST', `/places/${shed.id}/move`, { parentId: null, propertyId: cabin });
    expect(moved.statusCode).toBe(200);
    const there = await tree(cabin);
    expect(there.filter((row) => [shed.id, rack.id, bin.id].includes(row.id))).toHaveLength(3);
    expect((await tree(hillside)).some((row) => [shed.id, rack.id, bin.id].includes(row.id))).toBe(false);
  });

  it('stops at 8 levels, on create and on move', async () => {
    const deep = await property(home, 'Deep');
    let parent: string | null = null;
    const chain: string[] = [];
    for (let level = 1; level <= 8; level += 1) {
      parent = (await place(deep, `Level ${level}`, parent)).id;
      chain.push(parent);
    }
    const ninth = await call(home, 'POST', '/places', { propertyId: deep, parentId: parent, name: 'Level 9', kind: 'room' });
    expect(code(ninth)).toBe('PLACE_TOO_DEEP');
    const pair = await place(deep, 'Pair');
    await place(deep, 'Inside', pair.id);
    const move = await call(home, 'POST', `/places/${pair.id}/move`, { parentId: chain[6] });
    expect(code(move)).toBe('PLACE_TOO_DEEP');
  });

  it('lets two moves at once finish without a cycle', async () => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const a = await place(cabin, `A${attempt}`);
      const b = await place(cabin, `B${attempt}`);
      const results = await Promise.all([
        call(home, 'POST', `/places/${a.id}/move`, { parentId: b.id }),
        call(home, 'POST', `/places/${b.id}/move`, { parentId: a.id }),
      ]);
      expect(results.map((res) => res.statusCode).sort()).toEqual([200, 409]);
      const rows = await tree(cabin);
      expect(rows.filter((row) => row.id === a.id || row.id === b.id)).toHaveLength(2);
    }
  });

  it('hides an archived place with what is inside it, and restores it', async () => {
    const attic = await place(hillside, 'Attic');
    const trunk = await place(hillside, 'Trunk', attic.id);
    expect((await call(home, 'POST', `/places/${attic.id}/archive`)).statusCode).toBe(200);
    expect((await tree(hillside)).some((row) => row.id === attic.id || row.id === trunk.id)).toBe(false);
    expect((await tree(hillside, '?archived=true')).find((row) => row.id === attic.id)?.archivedAt).not.toBeNull();
    const into = await call(home, 'POST', '/places', { propertyId: hillside, parentId: trunk.id, name: 'Hat', kind: 'other' });
    expect(code(into)).toBe('PLACE_ARCHIVED');
    expect((await call(home, 'POST', `/places/${attic.id}/restore`)).statusCode).toBe(200);
    expect((await tree(hillside)).some((row) => row.id === trunk.id)).toBe(true);
  });

  it('archives a property, which then takes no new place', async () => {
    const old = await property(home, 'Old unit');
    expect((await call(home, 'POST', `/properties/${old}/archive`)).statusCode).toBe(200);
    const active = data<{ items: Array<{ id: string }> }>(await call(home, 'GET', '/properties?pageSize=100'));
    const archived = data<{ items: Array<{ id: string }> }>(await call(home, 'GET', '/properties?archived=true'));
    expect(active.items.map((row) => row.id)).not.toContain(old);
    expect(archived.items.map((row) => row.id)).toEqual([old]);
    const res = await call(home, 'POST', '/places', { propertyId: old, name: 'Bay', kind: 'other' });
    expect(code(res)).toBe('PROPERTY_ARCHIVED');
    expect((await call(home, 'POST', `/properties/${old}/restore`)).statusCode).toBe(200);
  });

  it('deletes only an empty place, saying what is still inside', async () => {
    const closet = await place(hillside, 'Closet');
    const hook = await place(hillside, 'Hook', closet.id);
    const refused = await call(home, 'DELETE', `/places/${closet.id}`);
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({ code: 'PLACE_NOT_EMPTY', details: { places: 1, lots: 0, assets: 0 } });
    expect((await call(home, 'DELETE', `/places/${hook.id}`)).statusCode).toBe(204);
    expect((await call(home, 'DELETE', `/places/${closet.id}`)).statusCode).toBe(204);
  });

  it('answers 404 to another household for every route, and changes nothing', async () => {
    const mine = await place(hillside, 'Study');
    const theirProperty = await property(other, 'Their house');
    const before = await tree(hillside, '?archived=true');
    const attempts: Array<[Method, string, object?]> = [
      ['PATCH', `/properties/${hillside}`, { name: 'Taken' }],
      ['POST', `/properties/${hillside}/archive`],
      ['POST', `/properties/${hillside}/restore`],
      ['GET', `/properties/${hillside}/places`],
      ['POST', '/places', { propertyId: hillside, name: 'Intruder', kind: 'room' }],
      ['POST', '/places', { propertyId: theirProperty, parentId: mine.id, name: 'Intruder', kind: 'room' }],
      ['PATCH', `/places/${mine.id}`, { name: 'Taken' }],
      ['POST', `/places/${mine.id}/move`, { parentId: null }],
      ['POST', `/places/${mine.id}/move`, { parentId: null, propertyId: theirProperty }],
      ['POST', `/places/${mine.id}/archive`],
      ['POST', `/places/${mine.id}/restore`],
      ['DELETE', `/places/${mine.id}`],
    ];
    for (const [method, url, payload] of attempts) {
      const res = await call(other, method, url, payload);
      expect([method, url, res.statusCode]).toEqual([method, url, 404]);
    }
    expect(data<{ items: unknown[] }>(await call(other, 'GET', '/properties')).items).toHaveLength(1);
    // Their own place cannot be moved into our property or under our place.
    const theirs = data<Place>(await call(other, 'POST', '/places', { propertyId: theirProperty, name: 'Den', kind: 'room' }));
    expect((await call(other, 'POST', `/places/${theirs.id}/move`, { parentId: mine.id })).statusCode).toBe(404);
    expect((await call(other, 'POST', `/places/${theirs.id}/move`, { parentId: null, propertyId: hillside })).statusCode).toBe(404);
    expect(await tree(hillside, '?archived=true')).toEqual(before);
  });

  it('lets a viewer read and refuses every write with 403', async () => {
    const nook = await place(hillside, 'Nook');
    expect((await call(viewer, 'GET', '/properties')).statusCode).toBe(200);
    expect((await call(viewer, 'GET', `/properties/${hillside}/places`)).statusCode).toBe(200);
    const writes: Array<[Method, string, object?]> = [
      ['POST', '/properties', { name: 'No', kind: 'home' }],
      ['PATCH', `/properties/${hillside}`, { name: 'No' }],
      ['POST', `/properties/${hillside}/archive`],
      ['POST', `/properties/${hillside}/restore`],
      ['POST', '/places', { propertyId: hillside, name: 'No', kind: 'room' }],
      ['PATCH', `/places/${nook.id}`, { name: 'No' }],
      ['POST', `/places/${nook.id}/move`, { parentId: null }],
      ['POST', `/places/${nook.id}/archive`],
      ['POST', `/places/${nook.id}/restore`],
      ['DELETE', `/places/${nook.id}`],
    ];
    for (const [method, url, payload] of writes) {
      const res = await call(viewer, method, url, payload);
      expect([method, url, res.statusCode]).toEqual([method, url, 403]);
    }
  });

  it('refuses an anonymous caller and input it does not understand', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/properties' })).statusCode).toBe(401);
    expect((await call(home, 'POST', '/properties', { name: '', kind: 'castle' })).statusCode).toBe(400);
    expect((await call(home, 'PATCH', `/properties/${hillside}`, {})).statusCode).toBe(400);
    expect((await call(home, 'GET', '/properties/not-a-uuid/places')).statusCode).toBe(400);
  });

  it('keeps the rows inside their household at the database', async () => {
    const prisma = app.get(PrismaService);
    expect(await prisma.property.count({ where: { id: hillside } })).toBe(0);
    expect(await prisma.runInOrg(orgIds[1] as string, (tx) => tx.property.count({ where: { id: hillside } }))).toBe(0);
    expect(await prisma.runInOrg(orgIds[1] as string, (tx) => tx.place.count({ where: { propertyId: hillside } }))).toBe(0);
    // A link into another household is refused by the foreign key itself.
    await expect(
      prisma.runInOrg(orgIds[1] as string, (tx) =>
        tx.place.create({ data: { orgId: orgIds[1] as string, propertyId: hillside, name: 'x', kind: 'room', labelCode: run.padStart(16, 'x') } }),
      ),
    ).rejects.toThrow();
  });
});
