// Removing a person and removing a household, on real PostgreSQL as an ordinary
// role, by the platform's own purge and offboarding jobs. Only the object store
// is in memory.
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { randomUUID } from 'node:crypto';

process.env.TENANCY_MODE = 'multi';

import { OrgOffboardHandler, UserPurgeRunner } from '@marinoscar/platform-api/user-data';

import { createApp } from '../../src/main';
import { PrismaService } from '../../src/prisma/prisma.service';
import { PrismaSystemService } from '../../src/prisma/prisma-system.service';
import { call, createHouseholds, data, type Households } from '../places/households';
import { connectStore, domainRows, fill, runExport, store, upload } from './household-data';

let app: NestFastifyApplication;
let connected: ReturnType<typeof connectStore>;
const made: Households[] = [];

const system = () => app.get(PrismaSystemService);
const rowsOf = (org: string) => domainRows(app, org);
const objectsOf = (org: string) => system().runAsSystem('migration-tooling', (tx) => tx.storageObject.count({ where: { orgId: org } }));
const idOf = async (token: string) => data<{ id: string }>(await call(app, token, 'GET', '/auth/me')).id;

async function households(): Promise<Households> {
  const pair = await createHouseholds(app);
  made.push(pair);
  return pair;
}

beforeAll(async () => {
  app = await createApp();
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  connected = connectStore();
});

afterAll(async () => {
  connected?.mockRestore();
  for (const pair of made) {
    await system().runAsSystem('purge', async (tx) => {
      const where = { orgId: { in: pair.orgIds } };
      await tx.evidence.deleteMany({ where });
      await tx.storageObject.deleteMany({ where });
    });
    await pair.remove();
  }
  await app?.close();
});

describe('a person leaves', () => {
  it('takes their name off the records, which stay with their history and files', async () => {
    const pair = await households();
    const orgId = pair.orgIds[0];
    await fill(app, pair.home, 'Hillside');
    const me = await idOf(pair.home);
    const before = await rowsOf(orgId);
    const named = () =>
      system().runAsSystem('migration-tooling', async (tx) => [
        await tx.property.count({ where: { createdByUserId: me } }),
        await tx.place.count({ where: { createdByUserId: me } }),
        await tx.product.count({ where: { createdByUserId: me } }),
        await tx.fact.count({ where: { recordedByUserId: me } }),
        await tx.inventoryMovement.count({ where: { actorUserId: me } }),
        await tx.evidence.count({ where: { createdByUserId: me } }),
      ]);
    expect((await named()).every((count) => count > 0)).toBe(true);

    await app.get(UserPurgeRunner, { strict: false }).purgeAndRemoveUser(me, randomUUID());

    expect(await named()).toEqual([0, 0, 0, 0, 0, 0]);
    // Their conversations were theirs alone, and go with them.
    expect(await rowsOf(orgId)).toEqual({ ...before, Conversation: 0, Message: 0, MessageStep: 0, ProposedChange: 0 });
    // The kept file is the household's, not the person's: it is still there.
    const evidence = await system().runAsSystem('migration-tooling', (tx) =>
      tx.evidence.findMany({ where: { orgId }, select: { object: { select: { storageKey: true } } } }),
    );
    expect(evidence).toHaveLength(1);
    for (const { object } of evidence) expect(store.has(object.storageKey)).toBe(true);
  });
});

describe('the household is removed', () => {
  let orgId: string;
  let otherOrgId: string;
  let actorId: string;
  /** What the store held apart from this household. */
  let otherKeys: string[];

  beforeAll(async () => {
    const pair = await households();
    [orgId, otherOrgId] = pair.orgIds;
    actorId = await idOf(pair.other);
    await fill(app, pair.other, 'Lakeside');
    otherKeys = [...store.keys()].sort();
    await fill(app, pair.home, 'Hillside');
    // A file uploaded and never kept, and an export: both are the household's too.
    await upload(app, pair.home, 'loose.png');
    await runExport(app, pair.home, 'inventory', 'json');
  });

  it('cannot rewrite or delete history on the way, only the platform purge can', async () => {
    const prisma = app.get(PrismaService);
    await expect(prisma.runInOrg(orgId, (tx) => tx.movementLine.deleteMany({}))).rejects.toThrow('append-only');
    await expect(prisma.runInOrg(orgId, (tx) => tx.inventoryMovement.deleteMany({}))).rejects.toThrow('append-only');
    await expect(system().runAsSystem('purge', (tx) => tx.inventoryMovement.updateMany({ where: { orgId }, data: { note: 'changed' } }))).rejects.toThrow(
      'append-only',
    );
  });

  it('leaves no row in any domain table and no stored file, and the other household whole', async () => {
    const otherRows = await rowsOf(otherOrgId);
    const otherObjects = await objectsOf(otherOrgId);
    expect(Object.entries(await rowsOf(orgId)).filter(([, count]) => count === 0)).toEqual([]);
    const ourKeys = [...store.keys()].filter((key) => !otherKeys.includes(key));
    // The kept file and its two small versions, the loose upload and the export file.
    expect(ourKeys).toHaveLength(5);
    expect(ourKeys.filter((key) => key.startsWith(`evidence-previews/${orgId}/`))).toHaveLength(2);
    expect(ourKeys.some((key) => key.startsWith('exports/'))).toBe(true);

    const job = await system().runAsSystem('migration-tooling', (tx) =>
      tx.job.create({
        data: { type: 'org.offboard', reason: 'rerun', status: 'running', payload: { orgId, actorUserId: actorId, userDisposition: 'keep' } },
      }),
    );
    await app.get(OrgOffboardHandler, { strict: false }).process(job);
    await system().runAsSystem('migration-tooling', (tx) => tx.job.deleteMany({ where: { id: job.id } }));

    expect(await system().runAsSystem('migration-tooling', (tx) => tx.organization.count({ where: { id: orgId } }))).toBe(0);
    expect(Object.entries(await rowsOf(orgId)).filter(([, count]) => count > 0)).toEqual([]);
    expect(await objectsOf(orgId)).toBe(0);
    // Nothing of this household is left under any prefix.
    expect([...store.keys()].sort()).toEqual(otherKeys);
    expect(await rowsOf(otherOrgId)).toEqual(otherRows);
    expect(await objectsOf(otherOrgId)).toBe(otherObjects);
  });
});
