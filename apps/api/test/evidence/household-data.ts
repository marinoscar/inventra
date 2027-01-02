// For the export and removal suites: an object store in memory (only the
// provider under the platform's storage slice is replaced), and one household
// with something in every domain table, made through the API. Every record is
// invented. Set TENANCY_MODE=multi before the app is created.
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';

import { ResolvingStorageProvider, type StorageProvider } from '@marinoscar/platform-api/storage';
import sharp from 'sharp';

import { CaptureResults } from '../../src/domain/capture/capture.results';
import { PrismaSystemService } from '../../src/prisma/prisma-system.service';
import { call, data } from '../places/households';
import { domainModels } from '../architecture/domain-models';

// Photos are processed by jobs: do not wait out the worker's idle poll.
process.env.JOBS_POLL_MS = '100';

export const store = new Map<string, Buffer>();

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
  async getSignedDownloadUrl(key: string) {
    return `https://files.example.test/${key}`;
  },
  async delete(key: string) {
    store.delete(key);
  },
  async abortMultipartUpload() {},
} as unknown as StorageProvider;

/** Every call of the platform's store goes to memory. */
export const connectStore = () =>
  jest
    .spyOn(ResolvingStorageProvider.prototype as unknown as { delegate(): Promise<StorageProvider> }, 'delegate')
    .mockImplementation(async () => fake);

/** An invented picture large enough for small versions, different every time. */
const png = () =>
  sharp({ create: { width: 400, height: 300, channels: 3, background: '#3a5f7d' } })
    .withExif({ IFD0: { ImageDescription: `invented ${randomUUID()}` } })
    .png()
    .toBuffer();

/** Polls until a job has done its part. */
async function until(done: () => Promise<boolean>, what: string): Promise<void> {
  for (let attempt = 0; attempt < 300; attempt += 1) {
    if (await done()) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`${what} was not finished`);
}

export async function upload(app: NestFastifyApplication, token: string, name: string): Promise<string> {
  const boundary = `----invented${randomUUID()}`;
  const head = `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: image/png\r\n\r\n`;
  const res = await app.inject({
    method: 'POST',
    url: '/api/storage/objects',
    headers: { authorization: `Bearer ${token}`, 'content-type': `multipart/form-data; boundary=${boundary}` },
    payload: Buffer.concat([Buffer.from(head), await png(), Buffer.from(`\r\n--${boundary}--\r\n`)]),
  });
  expect([res.statusCode, res.statusCode === 201 ? '' : res.body]).toEqual([201, '']);
  const { id } = data<{ id: string }>(res);
  await until(async () => data<{ status: string }>(await call(app, token, 'GET', `/storage/objects/${id}`)).status === 'ready', 'the upload');
  return id;
}

export interface Household {
  productId: string;
  assetId: string;
  lotIds: string[];
  evidenceId: string;
  /** A word that is in this household's names and nowhere else. */
  mark: string;
}

/**
 * One of everything: a property with places two deep, a product with
 * attributes, a code and extra details, a stock lot received, used, moved and
 * undone, an asset, and a file that supports several of them.
 */
export async function fill(app: NestFastifyApplication, token: string, mark: string): Promise<Household> {
  const post = async <T>(url: string, payload: object): Promise<T> => {
    const res = await call(app, token, 'POST', url, payload);
    expect([url, res.statusCode, res.statusCode === 201 ? '' : res.body]).toEqual([url, 201, '']);
    return data<T>(res);
  };
  const move = async <T>(url: string, payload: object): Promise<T> => {
    const res = await app.inject({
      method: 'POST',
      url: `/api/movements/${url}`,
      headers: { authorization: `Bearer ${token}`, 'idempotency-key': randomUUID() },
      payload,
    });
    expect([url, res.statusCode, res.statusCode === 201 ? '' : res.body]).toEqual([url, 201, '']);
    return data<T>(res);
  };
  type Moved = { movement: { id: string }; lots: Array<{ id: string; quantity: number }> };

  const property = await post<{ id: string }>('/properties', { name: `${mark} house`, kind: 'home' });
  const room = await post<{ id: string }>('/places', { propertyId: property.id, parentId: null, name: `${mark} pantry`, kind: 'room' });
  const shelf = await post<{ id: string }>('/places', { propertyId: property.id, parentId: room.id, name: `${mark} shelf`, kind: 'shelf' });
  const product = await post<{ id: string }>('/products', {
    name: `${mark} bulb`,
    brand: 'Invented Lamps',
    categoryId: 'lighting',
    attributes: { base: 'E26', power: 8, dimmable: true },
    extraDetails: [{ label: 'Glass', value: 'frosted' }],
    codes: [{ kind: 'ean13', code: '0012345678905' }],
  });
  const asset = await post<{ assetId: string }>('/inventory/items', { kind: 'asset', productId: product.id, placeId: shelf.id });
  const received = await move<Moved>('receive', { productId: product.id, quantity: 12.5, placeId: shelf.id, expiresOn: '2027-03-04' });
  const lotId = received.lots[0]!.id;
  await move('use', { lotId, quantity: 2 });
  const moved = await move<Moved>('move', { lotId, quantity: 3, toPlaceId: room.id });
  await move(`${moved.movement.id}/undo`, {});
  await move('move', { lotId, quantity: 1, toPlaceId: room.id });

  const purchase = await post<{ id: string }>('/purchases', { seller: `${mark} shop`, orderNumber: `${mark}-1`, returnDays: 30, lines: [{ lotId, unitPrice: 2.5 }] });

  const objectId = await upload(app, token, `${mark}-photo.png`);
  const evidence = await post<{ id: string }>('/evidence', { storageObjectId: objectId, kind: 'photo', title: `${mark} photo`, takenOn: '2026-02-03' });
  await until(
    async () => data<{ previewState: string }>(await call(app, token, 'GET', `/evidence/${evidence.id}`)).previewState === 'ready',
    'the small versions',
  );
  for (const target of [{ productId: product.id }, { assetId: asset.assetId, field: 'serialNumber' }, { lotId }, { placeId: room.id }, { movementId: received.movement.id }, { purchaseId: purchase.id }]) {
    await post(`/evidence/${evidence.id}/links`, target);
  }

  // A capture with its photo, a proposal and what accepting it made. The job is
  // let finish first, then the capture is put back to take the proposal.
  const capture = await post<{ id: string; photos: Array<{ id: string }> }>('/captures', { evidenceIds: [evidence.id], placeId: room.id });
  const statusOf = async () => data<{ status: string }>(await call(app, token, 'GET', `/captures/${capture.id}`)).status;
  await until(async () => (await statusOf()) !== 'processing', 'the capture');
  // A vector, as the embedding job would have made it.
  await app.get(PrismaSystemService).runAsSystem('migration-tooling', async (tx) => {
    const entry = await tx.searchEntry.findFirstOrThrow({ where: { productId: product.id } });
    const vector = { part: 'what', model: 'invented-model', dimensions: 1, contentHash: 'x', vector: new Uint8Array(4) };
    await tx.searchVector.create({ data: { orgId: entry.orgId, entryId: entry.id, ...vector } });
  });
  const { orgId } = await app.get(PrismaSystemService).runAsSystem('migration-tooling', async (tx) => {
    await tx.captureSession.update({ where: { id: capture.id }, data: { status: 'processing' } });
    await tx.captureGroup.updateMany({ where: { sessionId: capture.id }, data: { status: 'waiting' } });
    return tx.captureSession.findUniqueOrThrow({ where: { id: capture.id }, select: { orgId: true } });
  });
  await app
    .get(CaptureResults, { strict: false })
    .ready(orgId, capture.id, [
      { photoId: capture.photos[0]!.id, name: `${mark} jar`, box: { x: 0.1, y: 0.1, w: 0.5, h: 0.5 } },
      // Named like the product, so it is offered, and then said to be different.
      { name: `${mark} bulb` },
    ]);
  const [proposal, similar] = data<{ proposals: Array<{ id: string }> }>(await call(app, token, 'GET', `/captures/${capture.id}`)).proposals;
  expect((await call(app, token, 'PATCH', `/proposals/${similar!.id}`, { productId: null })).statusCode).toBe(200);
  const added = await app.inject({
    method: 'POST',
    url: `/api/captures/${capture.id}/accept`,
    headers: { authorization: `Bearer ${token}`, 'idempotency-key': randomUUID() },
    payload: { proposalIds: [proposal!.id] },
  });
  expect([added.statusCode, added.statusCode === 201 ? '' : added.body]).toEqual([201, '']);

  const detail = await call(app, token, 'GET', `/products/${product.id}`);
  expect(detail.statusCode).toBe(200);
  const lots = await app.get(PrismaSystemService).runAsSystem('migration-tooling', (tx) =>
    tx.stockLot.findMany({ where: { productId: product.id }, select: { id: true } }),
  );
  // A conversation with a step. Written as rows: answering needs a model.
  await app.get(PrismaSystemService).runAsSystem('migration-tooling', async (tx) => {
    const { orgId, createdByUserId } = await tx.property.findUniqueOrThrow({ where: { id: property.id } });
    const conversation = await tx.conversation.create({ data: { orgId, userId: createdByUserId!, title: `${mark} question` } });
    const message = await tx.message.create({
      data: { orgId, conversationId: conversation.id, role: 'assistant', content: `${mark} answer`, status: 'done' },
    });
    await tx.proposedChange.create({
      data: { orgId, userId: createdByUserId!, conversationId: conversation.id, messageId: message.id, changes: [], basis: {}, expiresAt: new Date() },
    });
    await tx.itemCompletion.create({
      data: { orgId, userId: createdByUserId!, productId: product.id, evidenceIds: [evidence.id], status: 'done', result: { shows: `${mark} drill` } },
    });
    await tx.messageStep.create({
      data: { orgId, messageId: message.id, position: 0, tool: 'find_items', label: 'Searched your things', durationMs: 1, outcome: 'ok' },
    });
  });
  return { productId: product.id, assetId: asset.assetId, lotIds: lots.map((lot) => lot.id), evidenceId: evidence.id, mark };
}

/**
 * Requests an export and waits for the app's job worker to write it. Answers
 * the stored file.
 */
export async function runExport(app: NestFastifyApplication, token: string, source: string, format: string): Promise<Buffer> {
  const requested = await call(app, token, 'POST', '/exports', { source, format });
  expect([requested.statusCode, requested.statusCode === 202 ? '' : requested.body]).toEqual([202, '']);
  const { id } = data<{ id: string }>(requested);
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const { status } = data<{ status: string }>(await call(app, token, 'GET', `/exports/${id}`));
    if (status === 'ready') return store.get([...store.keys()].find((key) => key.startsWith('exports/') && key.includes(id))!)!;
    if (status === 'failed') throw new Error(`export ${source} as ${format} failed`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`export ${source} as ${format} was not run`);
}

/** The rows of a household, per domain table. */
export async function domainRows(app: NestFastifyApplication, orgId: string): Promise<Record<string, number>> {
  return app.get(PrismaSystemService).runAsSystem('migration-tooling', async (tx) => {
    const counts: Record<string, number> = {};
    for (const { name } of domainModels()) {
      const delegate = (tx as unknown as Record<string, { count(args: object): Promise<number> }>)[name.charAt(0).toLowerCase() + name.slice(1)]!;
      counts[name] = await delegate.count({ where: { orgId } });
    }
    return counts;
  });
}
