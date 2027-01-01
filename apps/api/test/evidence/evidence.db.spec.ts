// Evidence on real PostgreSQL, as an ordinary role (row-level security in
// force), in multi-organization mode. The object store is in memory: only the
// provider under the platform's storage slice is replaced, so uploads, the
// platform's rows, deletes, purges and signed addresses run as they do live.
// Every file here is invented.
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { createHash, randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';

process.env.TENANCY_MODE = 'multi';
process.env.JOBS_POLL_MS = '100';

import { ResolvingStorageProvider, StorageCleanupHandler, type StorageProvider } from '@marinoscar/platform-api/storage';
import { OrgOffboardHandler, UserPurgeRunner } from '@marinoscar/platform-api/user-data';

import { EvidenceObjectRemoveHandler } from '../../src/domain/evidence/evidence-remove.job';
import { EVIDENCE_MAX_BYTES, EVIDENCE_OBJECT_REMOVE_JOB } from '../../src/domain/evidence/evidence.files';
import { createApp } from '../../src/main';
import { PrismaSystemService } from '../../src/prisma/prisma-system.service';
import { call as request, createHouseholds, data, type Households, type Method } from '../places/households';

let app: NestFastifyApplication;
let households: Households;
let home: string;
let viewer: string;
let other: string;
let homeId: string;
let orgId: string;

const store = new Map<string, Buffer>();
let refuseDeletes = false;

const fake = {
  kind: 's3',
  partUploadMode: 'presigned',
  getBucket: () => 'invented-bucket',
  async upload(key: string, stream: Readable) {
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(Buffer.from(chunk as Uint8Array));
    store.set(key, Buffer.concat(chunks));
    return { key, bucket: 'invented-bucket', location: key };
  },
  async download(key: string) {
    const bytes = store.get(key);
    if (!bytes) throw new Error(`no such key ${key}`);
    return Readable.from([bytes]);
  },
  async getSignedDownloadUrl(key: string, options?: { expiresIn?: number; responseContentDisposition?: string }) {
    return `https://files.example.test/${key}?expires=${options?.expiresIn}&disposition=${options?.responseContentDisposition}`;
  },
  async delete(key: string) {
    if (refuseDeletes) throw new Error('the store is away');
    store.delete(key);
  },
  async abortMultipartUpload() {},
} as unknown as StorageProvider;

/** Every call of the platform's store goes to memory. Restored to see the unconfigured answer. */
const connectStore = () =>
  jest
    .spyOn(ResolvingStorageProvider.prototype as unknown as { delegate(): Promise<StorageProvider> }, 'delegate')
    .mockImplementation(async () => fake);
let connected: ReturnType<typeof connectStore>;

const PNG_HEADER = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const png = () => Buffer.concat([Buffer.from(PNG_HEADER), Buffer.from(randomUUID())]);
const pdf = () => Buffer.from(`%PDF-1.7\n% invented receipt ${randomUUID()}\n`);

const system = () => app.get(PrismaSystemService);
const call = (token: string, method: Method, url: string, payload?: object) => request(app, token, method, url, payload);
const made = async <T = { id: string }>(token: string, url: string, payload: object): Promise<T> => {
  const res = await call(token, 'POST', url, payload);
  expect([url, res.statusCode, res.statusCode === 201 ? '' : res.body]).toEqual([url, 201, '']);
  return data<T>(res);
};
const error = (res: { statusCode: number; json: () => unknown }) => {
  const body = res.json() as { code?: string; details?: Record<string, unknown> };
  return { status: res.statusCode, code: body.code, details: body.details };
};

/** An upload through the platform's own objects API. */
async function upload(token: string, bytes: Buffer, name = 'picture.png', type = 'image/png'): Promise<string> {
  const boundary = `----invented${randomUUID()}`;
  const head = `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: ${type}\r\n\r\n`;
  const res = await app.inject({
    method: 'POST',
    url: '/api/storage/objects',
    headers: { authorization: `Bearer ${token}`, 'content-type': `multipart/form-data; boundary=${boundary}` },
    payload: Buffer.concat([Buffer.from(head), bytes, Buffer.from(`\r\n--${boundary}--\r\n`)]),
  });
  expect([res.statusCode, res.statusCode === 201 ? '' : res.body]).toEqual([201, '']);
  const { id } = data<{ id: string }>(res);
  // A photo is processed by a job (its location is removed) before it can be kept.
  for (let tries = 0; tries < 300 && (await rowOf(id))?.status === 'processing'; tries += 1) await new Promise((done) => setTimeout(done, 50));
  return id;
}

interface Link {
  id: string;
  productId: string | null;
  assetId: string | null;
  placeId: string | null;
  field: string | null;
  page: number | null;
  region: object | null;
  isMain: boolean;
}
interface Evidence {
  id: string;
  kind: string;
  title: string | null;
  mimeType: string;
  sizeBytes: number;
  takenOn: string | null;
  createdBy: { id: string } | null;
  previewState: string;
  picture: { evidenceId: string; urls: Record<string, string | null> } | null;
  links: Link[];
  duplicate?: boolean;
}

/** Kept, and its preview job done (these invented bytes are no picture, so it ends `failed`). */
const keep = async (token: string, bytes: Buffer, kind = 'photo', name?: string, type?: string) => {
  const kept = await made<Evidence>(token, '/evidence', { storageObjectId: await upload(token, bytes, name, type), kind });
  for (let tries = 0; tries < 300 && (await detail(token, kept.id)).previewState === 'pending'; tries += 1) {
    await new Promise((done) => setTimeout(done, 50));
  }
  return kept;
};
const link = (token: string, evidenceId: string, payload: object) => made<Link>(token, `/evidence/${evidenceId}/links`, payload);
const detail = async (token: string, id: string) => data<Evidence>(await call(token, 'GET', `/evidence/${id}`));
const rowOf = (objectId: string) => system().runAsSystem('migration-tooling', (tx) => tx.storageObject.findUnique({ where: { id: objectId } }));
const objectOf = async (evidenceId: string) => {
  const row = await system().runAsSystem('migration-tooling', (tx) =>
    tx.evidence.findUniqueOrThrow({ where: { id: evidenceId }, select: { object: true, sha256: true } }),
  );
  return { ...row.object, sha256: row.sha256 };
};
const mains = async (evidenceIds: string[]) => (await Promise.all(evidenceIds.map((id) => detail(home, id)))).flatMap((e) => e.links.filter((l) => l.isMain).map(() => e.id));

const product = async (token = home) => (await made(token, '/products', { name: 'Invented kettle' })).id;
const property = async (token = home) => (await made(token, '/properties', { name: `Hillside house ${randomUUID().slice(0, 8)}`, kind: 'home' })).id;
const place = async (propertyId: string, token = home) =>
  (await made(token, '/places', { propertyId, parentId: null, name: `Shelf ${randomUUID().slice(0, 8)}`, kind: 'shelf' })).id;

/** One of each thing a file can support, in a household. */
async function targets(token: string) {
  const productId = await product(token);
  const propertyId = await property(token);
  const placeId = await place(propertyId, token);
  const asset = await made<{ assetId: string }>(token, '/inventory/items', { kind: 'asset', productId, placeId });
  const moved = await app.inject({
    method: 'POST',
    url: '/api/movements/receive',
    headers: { authorization: `Bearer ${token}`, 'idempotency-key': randomUUID() },
    payload: { productId, quantity: 4, placeId },
  });
  expect(moved.statusCode).toBe(201);
  const received = data<{ movement: { id: string }; lots: Array<{ id: string }> }>(moved);
  return { productId, assetId: asset.assetId, lotId: received.lots[0]!.id, placeId, movementId: received.movement.id };
}

beforeAll(async () => {
  app = await createApp();
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  households = await createHouseholds(app);
  ({ home, viewer, other } = households);
  orgId = households.orgIds[0];
  homeId = data<{ id: string }>(await call(home, 'GET', '/auth/me')).id;
  connected = connectStore();
});

afterAll(async () => {
  connected?.mockRestore();
  // The household's files go before the household: an organization with objects cannot be deleted.
  if (households) {
    await system().runAsSystem('migration-tooling', async (tx) => {
      await tx.evidence.deleteMany({ where: { orgId: { in: households.orgIds } } });
      await tx.storageObject.deleteMany({ where: { orgId: { in: households.orgIds } } });
    });
    await households.remove();
  }
  await app?.close();
});

describe('keeping a file', () => {
  it('answers 503 while storage is not set up', async () => {
    const id = await upload(home, png());
    connected.mockRestore();
    try {
      expect((await call(home, 'POST', '/evidence', { storageObjectId: id, kind: 'photo' })).statusCode).toBe(503);
    } finally {
      connected = connectStore();
    }
    expect(await rowOf(id)).toMatchObject({ uploadedById: homeId });
  });

  it('keeps the bytes, their real type and what was said about them, and takes the upload over', async () => {
    const bytes = pdf();
    const objectId = await upload(home, bytes, 'receipt.jpg', 'image/jpeg');
    const evidence = await made<Evidence>(home, '/evidence', { storageObjectId: objectId, kind: 'invoice', title: 'Kettle receipt', takenOn: '2026-03-01' });
    expect(evidence).toMatchObject({
      kind: 'invoice',
      title: 'Kettle receipt',
      takenOn: '2026-03-01',
      mimeType: 'application/pdf',
      sizeBytes: bytes.length,
      createdBy: { id: homeId },
      previewState: 'none',
      picture: null,
      links: [],
      duplicate: false,
    });
    expect((await objectOf(evidence.id)).sha256).toBe(createHash('sha256').update(bytes).digest('hex'));
    // The upload is nobody's now: the platform's owner-only routes refuse even the uploader.
    expect(await rowOf(objectId)).toMatchObject({ uploadedById: null, orgId });
    for (const [method, url] of [['GET', `/storage/objects/${objectId}`], ['GET', `/storage/objects/${objectId}/download`], ['DELETE', `/storage/objects/${objectId}`]] as const) {
      expect((await call(home, method, url)).statusCode).toBeGreaterThanOrEqual(403);
    }
    expect(store.has((await objectOf(evidence.id)).storageKey)).toBe(true);
  });

  it('stores the same bytes once: the second copy is removed, and sending one upload twice changes nothing', async () => {
    const bytes = png();
    const first = await keep(home, bytes);
    const secondId = await upload(home, bytes);
    const key = (await rowOf(secondId))!.storageKey;
    const second = await made<Evidence>(home, '/evidence', { storageObjectId: secondId, kind: 'other', title: 'Again' });
    expect(second).toMatchObject({ id: first.id, kind: 'photo', title: null, duplicate: true });
    expect(await rowOf(secondId)).toBeNull();
    expect(store.has(key)).toBe(false);

    const { id: objectId, storageKey } = await objectOf(first.id);
    const retried = await made<Evidence>(home, '/evidence', { storageObjectId: objectId, kind: 'photo' });
    expect(retried).toMatchObject({ id: first.id, duplicate: true });
    expect(store.has(storageKey)).toBe(true);
    expect(await rowOf(objectId)).not.toBeNull();
  });

  it('keeps one row when the same bytes arrive at the same moment', async () => {
    const bytes = png();
    const ids = [await upload(home, bytes), await upload(home, bytes), await upload(home, bytes)];
    const answers = await Promise.all(ids.map((storageObjectId) => made<Evidence>(home, '/evidence', { storageObjectId, kind: 'photo' })));
    expect(new Set(answers.map((a) => a.id)).size).toBe(1);
    expect(answers.filter((a) => !a.duplicate)).toHaveLength(1);
    expect((await Promise.all(ids.map(rowOf))).filter(Boolean)).toHaveLength(1);
  });

  it('refuses what is not a photo or PDF, whatever it is called, and what is over 25 MB', async () => {
    for (const bytes of [Buffer.from('<html><script>invented()</script>'), Buffer.from('GIF89a invented'), Buffer.alloc(0)]) {
      const storageObjectId = await upload(home, bytes, 'photo.png', 'image/png');
      expect(error(await call(home, 'POST', '/evidence', { storageObjectId, kind: 'photo' }))).toMatchObject({ status: 400, code: 'EVIDENCE_TYPE_NOT_ALLOWED' });
      expect(await rowOf(storageObjectId)).toMatchObject({ uploadedById: homeId });
    }
    const big = await upload(home, png());
    store.set((await rowOf(big))!.storageKey, Buffer.concat([Buffer.from(PNG_HEADER), Buffer.alloc(EVIDENCE_MAX_BYTES)]));
    expect(error(await call(home, 'POST', '/evidence', { storageObjectId: big, kind: 'photo' }))).toMatchObject({ status: 400, code: 'EVIDENCE_TOO_LARGE' });
  });

  it("takes only the caller's own finished upload that nothing else points at", async () => {
    const theirs = await upload(other, png());
    const neighbours = await upload(home, png());
    const refuse = async (token: string, storageObjectId: string) =>
      (await call(token, 'POST', '/evidence', { storageObjectId, kind: 'photo' })).statusCode;
    expect(await refuse(home, theirs)).toBe(404);
    expect(await refuse(other, neighbours)).toBe(404);
    expect(await refuse(home, randomUUID())).toBe(404);
    expect(await refuse(viewer, neighbours)).toBe(403);

    const set = (values: object) => system().runAsSystem('migration-tooling', (tx) => tx.storageObject.update({ where: { id: neighbours }, data: values }));
    await set({ status: 'processing' });
    expect(error(await call(home, 'POST', '/evidence', { storageObjectId: neighbours, kind: 'photo' }))).toMatchObject({ status: 409, code: 'EVIDENCE_NOT_READY' });
    await set({ status: 'ready', metadata: { purpose: 'avatar' } });
    expect(await refuse(home, neighbours)).toBe(404);
  });
});

describe('households', () => {
  it('lets another member read and open a file, and shows a second household nothing', async () => {
    const bytes = png();
    const evidence = await keep(home, bytes);
    const productId = await product();
    const made1 = await link(home, evidence.id, { productId });

    const read = await detail(viewer, evidence.id);
    expect(read).toMatchObject({ id: evidence.id, previewState: 'failed', picture: { evidenceId: evidence.id } });
    expect(read.picture!.urls).toMatchObject({ '320': null, '960': null, '1920': expect.stringContaining('expires=300') });
    const url = data<{ url: string; expiresAt: string }>(await call(viewer, 'GET', `/evidence/${evidence.id}/url`));
    expect(url.url).toContain('expires=300&disposition=inline');
    const left = new Date(url.expiresAt).getTime() - Date.now();
    expect(left).toBeGreaterThan(4 * 60_000);
    expect(left).toBeLessThanOrEqual(5 * 60_000);
    expect((await call(viewer, 'DELETE', `/evidence/${evidence.id}?confirm=true`)).statusCode).toBe(403);
    expect((await call(viewer, 'POST', `/evidence/${evidence.id}/links`, { productId })).statusCode).toBe(403);
    expect((await call(viewer, 'DELETE', `/evidence/links/${made1.id}`)).statusCode).toBe(403);

    for (const [method, path, payload] of [
      ['GET', `/evidence/${evidence.id}`],
      ['GET', `/evidence/${evidence.id}/url`],
      ['DELETE', `/evidence/${evidence.id}?confirm=true`],
      ['DELETE', `/evidence/links/${made1.id}`],
      ['POST', `/evidence/${evidence.id}/links`, { productId: await product(other) }],
    ] as const) {
      expect([path, (await call(other, method, path, payload)).statusCode]).toEqual([path, 404]);
    }
    expect(data<{ total: number }>(await call(other, 'GET', '/evidence')).total).toBe(0);
    expect(data<{ total: number }>(await call(other, 'GET', `/evidence?productId=${productId}`)).total).toBe(0);
    expect((await detail(home, evidence.id)).links).toHaveLength(1);

    // The same bytes in another household are that household's own copy, and it learns nothing of ours.
    const copy = await keep(other, bytes);
    expect(copy.duplicate).toBe(false);
    expect(copy.id).not.toBe(evidence.id);
    expect(copy.links).toEqual([]);
    expect((await call(home, 'GET', `/evidence/${copy.id}`)).statusCode).toBe(404);
  });

  it("refuses a link to another household's record, of every kind", async () => {
    const theirs = await targets(other);
    const ours = await keep(home, png());
    for (const [key, value] of Object.entries(theirs)) {
      const res = await call(home, 'POST', `/evidence/${ours.id}/links`, { [key]: value });
      expect([key, res.statusCode]).toEqual([key, 404]);
      expect((await call(home, 'POST', `/evidence/${ours.id}/links`, { [key]: randomUUID() })).statusCode).toBe(404);
    }
    expect((await detail(home, ours.id)).links).toEqual([]);
  });
});

describe('links', () => {
  it('supports every kind of record, with the page, region and fact, and lists by record', async () => {
    const ours = await targets(home);
    const receipt = await keep(home, pdf(), 'invoice');
    for (const [key, value] of Object.entries(ours)) {
      const extra = key === 'assetId' ? { field: 'acquiredOn', page: 1, region: { x: 0.1, y: 0.2, w: 0.5, h: 0.1 } } : {};
      const created = await link(home, receipt.id, { [key]: value, ...extra });
      expect(created).toMatchObject({ [key]: value, isMain: false, ...extra });
      const listed = data<{ items: Evidence[]; total: number }>(await call(viewer, 'GET', `/evidence?${key}=${value}`));
      expect([key, listed.items.map((item) => item.id)]).toEqual([key, [receipt.id]]);
    }
    // The same link again is the same link.
    const again = await link(home, receipt.id, { productId: ours.productId });
    const links = (await detail(home, receipt.id)).links;
    expect(links).toHaveLength(5);
    expect(links.map((l) => l.id)).toContain(again.id);

    expect((await call(home, 'POST', `/evidence/${receipt.id}/links`, { productId: ours.productId, placeId: ours.placeId })).statusCode).toBe(400);
    expect((await call(home, 'GET', `/evidence?productId=${ours.productId}&placeId=${ours.placeId}`)).statusCode).toBe(400);
    expect((await call(home, 'DELETE', `/evidence/links/${again.id}`)).statusCode).toBe(204);
    expect((await call(home, 'DELETE', `/evidence/links/${again.id}`)).statusCode).toBe(404);
    expect((await detail(home, receipt.id)).links).toHaveLength(4);
  });

  it('gives an item many files and one main picture: the first photo, then the oldest that remains', async () => {
    const productId = await product();
    const manual = await keep(home, pdf(), 'manual');
    const [first, second, third] = [await keep(home, png()), await keep(home, png()), await keep(home, png())];
    expect((await link(home, manual.id, { productId })).isMain).toBe(false);
    const main = await link(home, first.id, { productId });
    expect(main.isMain).toBe(true);
    expect((await link(home, second.id, { productId })).isMain).toBe(false);
    expect((await link(home, third.id, { productId })).isMain).toBe(false);
    const ids = [manual.id, first.id, second.id, third.id];
    expect(await mains(ids)).toEqual([first.id]);

    expect((await call(home, 'DELETE', `/evidence/links/${main.id}`)).statusCode).toBe(204);
    expect(await mains(ids)).toEqual([second.id]);
    expect((await call(home, 'DELETE', `/evidence/${second.id}?confirm=true`)).statusCode).toBe(204);
    expect(await mains([manual.id, first.id, third.id])).toEqual([third.id]);

    // The database refuses a second main picture, and a main picture of a movement.
    await expect(
      system().runAsSystem('migration-tooling', (tx) =>
        tx.evidenceLink.updateMany({ where: { orgId, productId }, data: { isMain: true } }),
      ),
    ).rejects.toThrow();
    const { movementId } = await targets(home);
    const moved = await link(home, first.id, { movementId });
    expect(moved.isMain).toBe(false);
    await expect(
      system().runAsSystem('migration-tooling', (tx) => tx.evidenceLink.update({ where: { id: moved.id }, data: { isMain: true } })),
    ).rejects.toThrow();
  });

  it('chooses one main picture when two arrive at once', async () => {
    const productId = await product();
    const photos = [await keep(home, png()), await keep(home, png()), await keep(home, png()), await keep(home, png())];
    await Promise.all(photos.map((photo) => link(home, photo.id, { productId })));
    expect(await mains(photos.map((photo) => photo.id))).toHaveLength(1);
  });
});

describe('deleting', () => {
  it('says what loses support first, and removes the bytes once confirmed', async () => {
    const ours = await targets(home);
    const receipt = await keep(home, pdf(), 'invoice');
    const supported = await link(home, receipt.id, { assetId: ours.assetId, field: 'serialNumber' });
    await link(home, receipt.id, { productId: ours.productId });
    const { storageKey, id: objectId } = await objectOf(receipt.id);

    const refused = error(await call(home, 'DELETE', `/evidence/${receipt.id}`));
    expect(refused).toMatchObject({ status: 409, code: 'EVIDENCE_IN_USE' });
    expect(refused.details!.facts).toEqual([{ field: 'serialNumber', assetId: ours.assetId }]);
    expect(refused.details!.links).toHaveLength(2);
    expect(refused.details!.links).toContainEqual(expect.objectContaining({ id: supported.id, assetId: ours.assetId }));
    expect(store.has(storageKey)).toBe(true);

    expect((await call(home, 'DELETE', `/evidence/${receipt.id}?confirm=true`)).statusCode).toBe(204);
    expect((await call(home, 'GET', `/evidence/${receipt.id}`)).statusCode).toBe(404);
    expect(store.has(storageKey)).toBe(false);
    expect(await rowOf(objectId)).toBeNull();
  });

  it('deletes what supports nothing without asking, and retries by a job when the store is away', async () => {
    const plain = await keep(home, png());
    const { storageKey, id: objectId } = await objectOf(plain.id);
    refuseDeletes = true;
    try {
      expect((await call(home, 'DELETE', `/evidence/${plain.id}`)).statusCode).toBe(204);
    } finally {
      refuseDeletes = false;
    }
    expect(store.has(storageKey)).toBe(true);
    const job = await system().runAsSystem('migration-tooling', (tx) =>
      tx.job.findFirstOrThrow({ where: { type: EVIDENCE_OBJECT_REMOVE_JOB, subjectId: objectId } }),
    );
    // The queue's worker runs it; running it again finds nothing left, which is done.
    for (let tries = 0; tries < 100 && (await rowOf(objectId)); tries += 1) await new Promise((done) => setTimeout(done, 100));
    expect(store.has(storageKey)).toBe(false);
    expect(await rowOf(objectId)).toBeNull();
    await app.get(EvidenceObjectRemoveHandler, { strict: false }).process(job);
    await system().runAsSystem('migration-tooling', (tx) => tx.job.deleteMany({ where: { id: job.id } }));
  });
});

describe('the records a file supports', () => {
  it('are changed, moved, split, joined, archived and deleted as before', async () => {
    const ours = await targets(home);
    const photo = await keep(home, png());
    for (const [key, value] of Object.entries(ours)) await link(home, photo.id, { [key]: value });
    const propertyId = await property();
    const elsewhere = await place(propertyId);
    const move = async (command: string, payload: object) => {
      const res = await app.inject({
        method: 'POST',
        url: `/api/movements/${command}`,
        headers: { authorization: `Bearer ${home}`, 'idempotency-key': randomUUID() },
        payload,
      });
      expect([command, res.statusCode, res.statusCode === 201 ? '' : res.body]).toEqual([command, 201, '']);
      return data<{ movement: { id: string } }>(res).movement.id;
    };
    // Split, then join the rest onto it, undo the join, and empty the place.
    await move('move', { lotId: ours.lotId, quantity: 1, toPlaceId: elsewhere });
    const joined = await move('move', { lotId: ours.lotId, quantity: 3, toPlaceId: elsewhere });
    await move(`${joined}/undo`, {});
    await move('move-all', { fromPlaceId: ours.placeId, toPlaceId: elsewhere });
    expect((await call(home, 'POST', `/products/${ours.productId}/archive?keepStock=true`)).statusCode).toBe(200);
    expect((await call(home, 'DELETE', `/places/${ours.placeId}`)).statusCode).toBe(204);

    // The place's link went with it; the file and its other links stay.
    const after = await detail(home, photo.id);
    expect(after.links).toHaveLength(4);
    expect(after.links.some((l) => l.placeId)).toBe(false);
  });
});

describe('when people and households leave', () => {
  it('keeps the file after its uploader deletes their data and account', async () => {
    const { orgIds } = households;
    const email = `leaver-${randomUUID()}@example.test`;
    await system().runAsSystem('migration-tooling', async (tx) => {
      const role = await tx.role.findUniqueOrThrow({ where: { name: 'contributor' } });
      const user = await tx.user.create({ data: { email, displayName: 'leaver', userSettings: { create: { value: {} } } } });
      await tx.membership.create({ data: { orgId: orgIds[0], userId: user.id, roleId: role.id } });
    });
    const login = await app.inject({ method: 'POST', url: '/api/auth/test/login', payload: { email, role: 'contributor' } });
    const leaver = new URL(String(login.headers.location)).searchParams.get('token')!;
    const leaverId = data<{ id: string }>(await call(leaver, 'GET', '/auth/me')).id;

    const evidence = await keep(leaver, png());
    const kept = await objectOf(evidence.id);
    const own = await upload(leaver, png());
    const ownKey = (await rowOf(own))!.storageKey;

    // The sweep of abandoned uploads does not touch a finished file, however old.
    await system().runAsSystem('migration-tooling', (tx) =>
      tx.storageObject.update({ where: { id: kept.id }, data: { createdAt: new Date('2020-01-01') } }),
    );
    await app.get(StorageCleanupHandler, { strict: false }).sweep();
    expect(await rowOf(kept.id)).not.toBeNull();

    // The platform's own purge: everything the person owns, then the person.
    await app.get(UserPurgeRunner, { strict: false }).purgeAndRemoveUser(leaverId, randomUUID());
    expect(await system().runAsSystem('migration-tooling', (tx) => tx.user.count({ where: { id: leaverId } }))).toBe(0);
    // Their own upload went; the household's file did not.
    expect(await rowOf(own)).toBeNull();
    expect(store.has(ownKey)).toBe(false);
    expect(await rowOf(kept.id)).not.toBeNull();
    expect(store.has(kept.storageKey)).toBe(true);
    expect((await detail(home, evidence.id)).createdBy).toBeNull();
    expect(data<{ url: string }>(await call(viewer, 'GET', `/evidence/${evidence.id}/url`)).url).toContain(kept.storageKey);
  });

  it('removes a household with its evidence, links and files', async () => {
    const theirs = await targets(other);
    const photo = await keep(other, png());
    for (const [key, value] of Object.entries(theirs)) await link(other, photo.id, { [key]: value });
    const { storageKey, id: objectId } = await objectOf(photo.id);
    const theirOrg = households.orgIds[1];
    const job = await system().runAsSystem('migration-tooling', async (tx) => {
      const actor = await tx.user.findFirstOrThrow({ where: { id: homeId } });
      return tx.job.create({
        data: {
          type: 'org.offboard',
          reason: 'rerun',
          status: 'running',
          payload: { orgId: theirOrg, actorUserId: actor.id, userDisposition: 'keep' },
        },
      });
    });
    await app.get(OrgOffboardHandler, { strict: false }).process(job);
    expect(await system().runAsSystem('migration-tooling', (tx) => tx.organization.count({ where: { id: theirOrg } }))).toBe(0);
    expect(await rowOf(objectId)).toBeNull();
    expect(store.has(storageKey)).toBe(false);
    await system().runAsSystem('migration-tooling', (tx) => tx.job.deleteMany({ where: { id: job.id } }));
  });
});
