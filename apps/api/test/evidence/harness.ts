// What the picture specs share: the app on real PostgreSQL with an in-memory
// object store under the platform's storage slice, two households, and the
// calls. Every image here is drawn by the test.
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';

process.env.TENANCY_MODE = 'multi';
process.env.JOBS_POLL_MS = '100';

import { ResolvingStorageProvider, type StorageProvider } from '@marinoscar/platform-api/storage';
import { OrgOffboardHandler } from '@marinoscar/platform-api/user-data';
import sharp from 'sharp';

import { createApp } from '../../src/main';
import { PrismaSystemService } from '../../src/prisma/prisma-system.service';
import { call as request, createHouseholds, data, type Households, type Method } from '../places/households';

export interface Picture {
  evidenceId: string;
  width: number | null;
  height: number | null;
  color: string | null;
  backdrop: string | null;
  focus: { x: number; y: number; w: number; h: number } | null;
  urls: Record<'320' | '960' | '1920', string | null>;
}
export interface Evidence {
  id: string;
  kind: string;
  mimeType: string;
  sizeBytes: number;
  previewState: string;
  picture: Picture | null;
  links: Array<{ id: string; productId: string | null; assetId: string | null; placeId: string | null; isMain: boolean }>;
  duplicate: boolean;
}

export const store = new Map<string, Buffer>();
const parts = new Map<string, Buffer>();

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
  async initMultipartUpload() {
    return { uploadId: randomUUID() };
  },
  async getSignedUploadUrl(key: string, uploadId: string, partNumber: number) {
    return `https://files.example.test/${key}?upload=${uploadId}&part=${partNumber}`;
  },
  async completeMultipartUpload(key: string) {
    store.set(key, parts.get(key)!);
    return { key, bucket: 'invented-bucket', location: key };
  },
  async getSignedDownloadUrl(key: string, options?: { expiresIn?: number }) {
    return `https://files.example.test/${key}?expires=${options?.expiresIn}`;
  },
  async delete(key: string) {
    store.delete(key);
  },
  async abortMultipartUpload() {},
} as unknown as StorageProvider;

export const wait = (ms = 50) => new Promise((done) => setTimeout(done, ms));

export async function until<T>(read: () => Promise<T>, done: (value: T) => boolean): Promise<T> {
  let value = await read();
  for (let tries = 0; tries < 400 && !done(value); tries += 1) {
    await wait();
    value = await read();
  }
  expect(done(value)).toBe(true);
  return value;
}

export interface World {
  app: NestFastifyApplication;
  households: Households;
  home: string;
  viewer: string;
  other: string;
}

/** Starts the app before the spec's tests and removes everything after them. */
export function world(): World {
  const w = {} as World;
  let connected: jest.SpyInstance;

  beforeAll(async () => {
    w.app = await createApp();
    await w.app.init();
    await w.app.getHttpAdapter().getInstance().ready();
    w.households = await createHouseholds(w.app);
    ({ home: w.home, viewer: w.viewer, other: w.other } = w.households);
    connected = jest
      .spyOn(ResolvingStorageProvider.prototype as unknown as { delegate(): Promise<StorageProvider> }, 'delegate')
      .mockImplementation(async () => fake);
  });

  afterAll(async () => {
    connected?.mockRestore();
    if (w.households) {
      // The household's files go before the household: an organization with objects cannot be deleted.
      await system(w).runAsSystem('migration-tooling', async (tx) => {
        const where = { orgId: { in: w.households.orgIds } };
        await tx.job.deleteMany({ where });
        await tx.evidence.deleteMany({ where });
        await tx.storageObject.deleteMany({ where });
      });
      await w.households.remove();
    }
    await w.app?.close();
  });

  return w;
}

export const system = (w: World) => w.app.get(PrismaSystemService);
export const call = (w: World, token: string, method: Method, url: string, payload?: object) => request(w.app, token, method, url, payload);
export async function made<T = { id: string }>(w: World, token: string, url: string, payload: object): Promise<T> {
  const res = await call(w, token, 'POST', url, payload);
  expect([url, res.statusCode, res.statusCode === 201 ? '' : res.body]).toEqual([url, 201, '']);
  return data<T>(res);
}
export const get = async <T>(w: World, token: string, url: string): Promise<T> => {
  const res = await call(w, token, 'GET', url);
  expect([url, res.statusCode, res.statusCode === 200 ? '' : res.body]).toEqual([url, 200, '']);
  return data<T>(res);
};

export const rowOf = (w: World, objectId: string) =>
  system(w).runAsSystem('migration-tooling', (tx) => tx.storageObject.findUnique({ where: { id: objectId } }));
/** The upload once its processing job has finished. */
export const settled = (w: World, objectId: string) => until(() => rowOf(w, objectId), (row) => row?.status !== 'processing');

/** An upload through the platform's own objects API, in one request. */
export async function upload(w: World, token: string, bytes: Buffer, type = 'image/jpeg', name = 'picture.jpg'): Promise<string> {
  const boundary = `----invented${randomUUID()}`;
  const head = `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: ${type}\r\n\r\n`;
  const res = await w.app.inject({
    method: 'POST',
    url: '/api/storage/objects',
    headers: { authorization: `Bearer ${token}`, 'content-type': `multipart/form-data; boundary=${boundary}` },
    payload: Buffer.concat([Buffer.from(head), bytes, Buffer.from(`\r\n--${boundary}--\r\n`)]),
  });
  expect([res.statusCode, res.statusCode === 201 ? '' : res.body]).toEqual([201, '']);
  const { id } = data<{ id: string }>(res);
  await settled(w, id);
  return id;
}

/** The same through the resumable route the web app uses. */
export async function uploadInParts(w: World, token: string, bytes: Buffer, type = 'image/jpeg'): Promise<string> {
  const started = await call(w, token, 'POST', '/storage/objects/upload/init', { name: 'picture.jpg', size: bytes.length, mimeType: type });
  expect([started.statusCode, started.statusCode === 201 ? '' : started.body]).toEqual([201, '']);
  const { objectId } = data<{ objectId: string }>(started);
  parts.set((await rowOf(w, objectId))!.storageKey, bytes);
  const done = await call(w, token, 'POST', `/storage/objects/${objectId}/upload/complete`, { parts: [{ partNumber: 1, eTag: '"invented"' }] });
  expect([done.statusCode < 300, done.statusCode < 300 ? '' : done.body]).toEqual([true, '']);
  await settled(w, objectId);
  return objectId;
}

export const detail = (w: World, token: string, id: string) => get<Evidence>(w, token, `/evidence/${id}`);

/** Keeps a file and waits for its small versions to be made or given up. */
export async function keep(w: World, token: string, bytes: Buffer, kind = 'photo', type?: string): Promise<Evidence> {
  const storageObjectId = await upload(w, token, bytes, type);
  const kept = await made<Evidence>(w, token, '/evidence', { storageObjectId, kind });
  const done = await until(() => detail(w, token, kept.id), (e) => e.previewState !== 'pending');
  return { ...done, duplicate: kept.duplicate };
}

/** Keeps that many different photos, a few at a time, and returns them in order. */
export async function keepMany(w: World, token: string, count: number, width = 320, height = 240): Promise<Evidence[]> {
  const AT_ONCE = 6;
  const kept: Evidence[] = [];
  while (kept.length < count) {
    const next = Array.from({ length: Math.min(AT_ONCE, count - kept.length) }, (_, index) => width + kept.length + index);
    kept.push(...(await Promise.all(next.map(async (wide) => keep(w, token, await picture(wide, height))))));
  }
  return kept;
}

export const storedOf = async (w: World, evidenceId: string) => {
  const row = await system(w).runAsSystem('migration-tooling', (tx) =>
    tx.evidence.findUniqueOrThrow({ where: { id: evidenceId }, select: { object: true, sha256: true, previews: true, focusSource: true } }),
  );
  const ids = [...new Set(Object.values((row.previews ?? {}) as Record<string, string>))];
  return { ...row, previews: (row.previews ?? {}) as Record<string, string>, previewIds: ids };
};

/** Removes a household the way the platform does. */
export async function offboard(w: World, orgId: string, actorUserId: string): Promise<void> {
  const job = await system(w).runAsSystem('migration-tooling', (tx) =>
    tx.job.create({
      data: { type: 'org.offboard', reason: 'rerun', status: 'running', payload: { orgId, actorUserId, userDisposition: 'keep' } },
    }),
  );
  await w.app.get(OrgOffboardHandler, { strict: false }).process(job);
  await system(w).runAsSystem('migration-tooling', (tx) => tx.job.deleteMany({ where: { id: job.id } }));
}

/** An invented photo: a coloured rectangle on a plain ground, different every time. */
export async function picture(
  width: number,
  height: number,
  { ground = '#3a5f7d', thing = '#d9a441', format = 'jpeg' as 'jpeg' | 'png' | 'webp' } = {},
): Promise<Buffer> {
  const mark = await sharp({ create: { width: Math.ceil(width / 4), height: Math.ceil(height / 4), channels: 3, background: thing } })
    .png()
    .toBuffer();
  const number = randomUUID().slice(0, 12);
  return sharp({ create: { width, height, channels: 3, background: ground } })
    .composite([{ input: mark, left: Math.floor(width / 3), top: Math.floor(height / 3) }])
    .withExif({ IFD0: { ImageDescription: `invented ${number}` } })
    [format]()
    .toBuffer();
}

export const product = async (w: World, token = w.home) => (await made(w, token, '/products', { name: 'Invented kettle' })).id;
export const property = async (w: World, token = w.home) =>
  (await made(w, token, '/properties', { name: `Hillside house ${randomUUID().slice(0, 8)}`, kind: 'home' })).id;
export const place = async (w: World, propertyId: string, token = w.home) =>
  (await made(w, token, '/places', { propertyId, parentId: null, name: `Shelf ${randomUUID().slice(0, 8)}`, kind: 'shelf' })).id;
export const link = (w: World, token: string, evidenceId: string, payload: object) =>
  made<{ id: string; isMain: boolean }>(w, token, `/evidence/${evidenceId}/links`, payload);
