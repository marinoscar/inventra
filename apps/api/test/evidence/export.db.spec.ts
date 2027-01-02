// A household's export, on real PostgreSQL as an ordinary role, through the
// platform's export routes and job. Only the object store is in memory.
import type { NestFastifyApplication } from '@nestjs/platform-fastify';

process.env.TENANCY_MODE = 'multi';

import { createApp } from '../../src/main';
import { PrismaSystemService } from '../../src/prisma/prisma-system.service';
import { domainModels } from '../architecture/domain-models';
import { call, createHouseholds, data, type Households } from '../places/households';
import { connectStore, domainRows, fill, runExport, type Household } from './household-data';

let app: NestFastifyApplication;
let households: Households;
let connected: ReturnType<typeof connectStore>;
let admin: string;
let orgId: string;
let ours: Household;
let theirs: Household;

const system = () => app.get(PrismaSystemService);
const snake = (name: string) => name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();

type Rows = Array<Record<string, unknown>>;

/** An export's JSON file, as made by the export routes and job. */
async function exported(token: string, source: string): Promise<{ datasets: Record<string, Rows>; text: string }> {
  const text = (await runExport(app, token, source, 'json')).toString('utf8');
  const parsed = JSON.parse(text) as { datasets: Record<string, { rows: Rows } | Rows> };
  const datasets = Object.fromEntries(Object.entries(parsed.datasets).map(([name, set]) => [name, Array.isArray(set) ? set : set.rows]));
  return { datasets, text };
}

beforeAll(async () => {
  app = await createApp();
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  connected = connectStore();
  households = await createHouseholds(app);
  orgId = households.orgIds[0];
  ours = await fill(app, households.home, 'Hillside');
  theirs = await fill(app, households.other, 'Lakeside');

  // The organization export is an administrator's: make our member one and sign in again.
  const me = data<{ id: string; email: string }>(await call(app, households.home, 'GET', '/auth/me'));
  await system().runAsSystem('migration-tooling', async (tx) => {
    const role = await tx.role.findUniqueOrThrow({ where: { name: 'org_admin' } });
    await tx.membership.updateMany({ where: { orgId, userId: me.id }, data: { roleId: role.id } });
  });
  const login = await app.inject({ method: 'POST', url: '/api/auth/test/login', payload: { email: me.email, role: 'contributor' } });
  admin = new URL(String(login.headers.location)).searchParams.get('token') as string;
});

afterAll(async () => {
  connected?.mockRestore();
  if (households) {
    await system().runAsSystem('purge', async (tx) => {
      const where = { orgId: { in: households.orgIds } };
      await tx.evidence.deleteMany({ where });
      await tx.storageObject.deleteMany({ where });
    });
    await households.remove();
  }
  await app?.close();
});

const TALK = ['Conversation', 'Message', 'MessageStep', 'ProposedChange'];

describe('a personal export', () => {
  it("holds the person's own talk with its messages and steps, and nobody else's", async () => {
    const { datasets, text } = await exported(households.home, 'user-data');
    for (const name of TALK) expect([name, datasets[snake(name)]?.length]).toEqual([name, 1]);
    expect(datasets.account).toHaveLength(1);
    expect(text).toContain(`${ours.mark} answer`);
    expect(text).not.toContain(theirs.mark);
    const other = await exported(households.viewer, 'user-data');
    expect(other.text).not.toContain(`${ours.mark} answer`);
    expect(other.datasets.message).toEqual([]);
  });
});

describe('the organization export', () => {
  it('holds every domain table, row for row, and no other household', async () => {
    const { datasets, text } = await exported(admin, 'org-data');
    const counts = await domainRows(app, orgId);
    // What a person said to the assistant is theirs alone, not the administrator's.
    for (const name of TALK) expect([name, counts[name]! > 0, datasets[snake(name)]]).toEqual([name, true, undefined]);
    expect(text).not.toContain(`${ours.mark} question`);
    expect(text).not.toContain(`${ours.mark} answer`);
    for (const name of ['organization', 'members']) expect(datasets[name]?.length).toBeGreaterThan(0);
    for (const { name } of domainModels().filter((each) => !TALK.includes(each.name))) {
      expect([name, datasets[snake(name)]?.length]).toEqual([name, counts[name]]);
      expect([name, counts[name]! > 0]).toEqual([name, true]);
    }
    expect(text).not.toContain(theirs.mark);
    expect(text).not.toContain(theirs.productId);
    expect(text).not.toContain(households.orgIds[1]);

    // Codes keep their leading zeros; decimals are numbers.
    expect(datasets.product_code![0]).toMatchObject({ code: '0012345678905' });
    expect(datasets.movement_line!.map((line) => line.delta)).toContain(12.5);
    // The files are listed by name and id; their bytes are not in the export.
    expect(datasets.storage_object!.map((object) => object.name)).toContain(`${ours.mark}-photo.png`);
  });
});

describe('the inventory export', () => {
  it('has a row per lot and per asset, with the place path, attributes, dates, quantity and source', async () => {
    const { datasets, text } = await exported(households.viewer, 'inventory');
    const rows = datasets.inventory!;
    const counts = await domainRows(app, orgId);
    expect(rows.filter((row) => row.kind === 'asset')).toHaveLength(counts.Asset!);
    expect(rows.filter((row) => row.kind === 'stock')).toHaveLength(counts.StockLot!);

    expect(rows.find((row) => row.id === ours.assetId)).toMatchObject({
      kind: 'asset',
      quantity: 1,
      name: 'Hillside bulb',
      category: 'Lighting',
      property: 'Hillside house',
      place: 'Hillside pantry > Hillside shelf',
      codes: 'ean13: 0012345678905',
      attribute_base: 'E26',
      attribute_power_w: 8,
      attribute_dimmable: true,
      extra_details: 'Glass: frosted',
    });
    const lot = rows.find((row) => row.kind === 'stock' && row.place === 'Hillside pantry > Hillside shelf')!;
    expect(lot).toMatchObject({ quantity: 9.5, unit: 'each', expires_on: '2027-03-04' });
    expect(String(lot.source)).toContain('stated');
    expect(text).not.toContain(theirs.mark);
    expect(text).not.toContain(theirs.productId);
  });

  it('lists every file with its name, id, what it supports and how to download it', async () => {
    const { datasets } = await exported(households.home, 'inventory');
    expect(datasets.files).toHaveLength((await domainRows(app, orgId)).Evidence!);
    const [file] = datasets.files!;
    expect(file).toMatchObject({ evidence_id: ours.evidenceId, file_name: 'Hillside-photo.png', taken_on: '2026-02-03' });
    expect(file!.supports).toContain('place: Hillside pantry');
    // The storage object behind a file is not given out: evidence is reached by its own id.
    const objects = await app.get(PrismaSystemService).runAsSystem('migration-tooling', (tx) =>
      tx.evidence.findMany({ where: { orgId }, select: { storageObjectId: true } }),
    );
    expect(Object.keys(file!)).not.toContain('file_id');
    for (const { storageObjectId } of objects) expect(JSON.stringify(datasets.files)).not.toContain(storageObjectId);
    expect(file!.how_to_download).toContain(`/api/evidence/${ours.evidenceId}/url`);
    // The address it gives works.
    expect((await call(app, households.home, 'GET', `/evidence/${ours.evidenceId}/url`)).statusCode).toBe(200);
  });

  it('is offered as CSV, XLSX and JSON, and each is written', async () => {
    const sources = data<{ items: Array<{ id: string; formats: Array<{ id: string }> }> }>(await call(app, households.viewer, 'GET', '/exports/sources'));
    expect(sources.items.find((source) => source.id === 'inventory')?.formats.map((format) => format.id)).toEqual(['csv', 'xlsx', 'json']);
    for (const format of ['csv', 'xlsx']) {
      // Both are zip containers.
      const file = await runExport(app, households.home, 'inventory', format);
      expect([format, file.subarray(0, 2).toString()]).toEqual([format, 'PK']);
    }
  });
});
