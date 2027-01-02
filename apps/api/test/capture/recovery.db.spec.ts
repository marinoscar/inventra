// The review fixes of the capture epic (#115) on real PostgreSQL: abandoned
// jobs, archived products, follow-up questions, open captures and label photos.
// Identification is held in the queue and its results handed over; the label
// job runs, with the platform's fake AI provider. Every record is invented.
import { randomUUID } from 'node:crypto';

import {
  createAiRuntimeHarness,
  FAKE_TEXT_MODEL_CAPABILITIES,
  HARNESS_MODEL,
  type AiRuntimeHarness,
} from '@marinoscar/platform-api/ai/testing';
import { JOB_SETTLED_EVENT, JobSettledEvent } from '@marinoscar/platform-api/jobs';
import { EventEmitter2 } from '@nestjs/event-emitter';

import { captureViewSchema, type NewProposal, type Question } from '../../src/domain/capture/capture.schemas';
import { CaptureResults } from '../../src/domain/capture/capture.results';
import { CaptureIdentifyHandler } from '../../src/domain/capture/identify.job';
import { questionFor } from '../../src/domain/capture/identify.map';
import { CaptureLabelHandler } from '../../src/domain/capture/label.job';
import { CapturePlaceHandler } from '../../src/domain/capture/place.job';
import { call, get, keep, made, picture, place, property, system, until, world, type Evidence } from '../evidence/harness';
import { data } from '../places/households';
import { hold } from './hold';

const w = world();

let jobs: jest.SpyInstance[];
let ai: AiRuntimeHarness;
let photo: Evidence;
let label: Evidence;
let theirs: Evidence;
let shelf: string;
/** What the fake model answers with; null: something that is not the schema. */
let reads: Record<string, unknown> | null = null;

interface Proposal {
  id: string;
  status: string;
  name: string;
  brand: string | null;
  model: string | null;
  categoryId: string | null;
  trackAs: string;
  countIsCertain: boolean;
  attributes: Record<string, unknown>;
  productId: string | null;
  product: { id: string; held: number } | null;
  question: Question | null;
  labelReading: string | null;
  editedFields: string[];
}
interface Capture {
  id: string;
  status: string;
  failureCode: string | null;
  photos: Array<{ id: string; evidenceId: string; isLabel: boolean }>;
  proposals: Proposal[];
}

const seenOnLabel = {
  photo: 1,
  name: 'Invented drill DX-2',
  description: null,
  brand: 'Invented Tools',
  model: 'DX-2',
  category: 'general',
  attributes: [],
  extraDetails: [{ label: 'Voltage', value: '18 V' }],
  quantity: 1,
  countIsCertain: true,
  looks: null,
  usedFor: null,
  alsoCalled: [],
  labelText: 'DX-2 18V',
  expiresOn: null,
  box: null,
  confidence: 0.95,
  photos: [],
  sources: [],
  maybeSameAs: null,
};

beforeAll(async () => {
  jobs = [CaptureIdentifyHandler, CapturePlaceHandler].map(hold);
  ai = createAiRuntimeHarness({
    models: [{ modelId: HARNESS_MODEL, capabilities: { ...FAKE_TEXT_MODEL_CAPABILITIES, inputModalities: ['text', 'image'] } }],
    fake: { responses: () => ({ outputText: reads ? JSON.stringify({ showsPlace: false, showsDocument: false, objects: [reads], strayPhotos: [] }) : 'nothing' }) },
  });
  const me = data<{ id: string }>(await call(w, w.home, 'GET', '/auth/me'));
  ai.addUserKey(me.id, 'sk-invented', [HARNESS_MODEL]);
  ai.setDefaultModel(me.id, { provider: 'openai', modelId: HARNESS_MODEL });
  Object.assign(w.app.get(CaptureLabelHandler, { strict: false }), { ai: ai.ai });
  photo = await keep(w, w.home, await picture(800, 600));
  label = await keep(w, w.home, await picture(640, 480));
  theirs = await keep(w, w.other, await picture(640, 480));
  shelf = await place(w, await property(w));
});
afterAll(() => jobs.forEach((job) => job.mockRestore()));

const org = () => w.households.orgIds[0];
const read = async (id: string) => {
  const view = await get<Capture>(w, w.home, `/captures/${id}`);
  captureViewSchema.parse(view);
  return view;
};
const start = (body: object = {}) => made<Capture>(w, w.home, '/captures', { evidenceIds: [photo.id], placeId: shelf, ...body });

async function ready(found: NewProposal[]): Promise<Capture> {
  const capture = await start();
  const photoId = capture.photos[0]!.id;
  const saved = await w.app.get(CaptureResults, { strict: false }).ready(org(), capture.id, found.map((each) => ({ photoId, ...each })));
  expect(saved).toBeTruthy();
  return read(capture.id);
}

const accept = async (captureId: string, proposalIds: string[]) => {
  const res = await w.app.inject({
    method: 'POST',
    url: `/api/captures/${captureId}/accept`,
    headers: { authorization: `Bearer ${w.home}`, 'idempotency-key': randomUUID() },
    payload: { proposalIds },
  });
  expect([res.statusCode, res.statusCode === 201 ? '' : res.body]).toEqual([201, '']);
  return data<{ accept: { items: Array<{ productId: string; lotId: string | null; assetIds: string[] }> }; capture: Capture }>(res);
};

const patch = async (proposal: Proposal, body: object): Promise<Proposal> => {
  const res = await call(w, w.home, 'PATCH', `/proposals/${proposal.id}`, body);
  expect([res.statusCode, res.statusCode === 200 ? '' : res.body]).toEqual([200, '']);
  return data<Capture>(res).proposals.find((each) => each.id === proposal.id)!;
};

const product = (body: object) => made<{ id: string }>(w, w.home, '/products', body);
const archive = async (id: string) =>
  expect((await call(w, w.home, 'POST', `/products/${id}/archive?keepStock=true`)).statusCode).toBeLessThan(300);

/** The jobs of a capture (each group has its own) or of a proposal. */
const about = (id: string) => ({ OR: [{ subjectId: id }, { payload: { path: ['sessionId'], equals: id }, subjectType: 'capture_group' }] });
const jobsOf = (id: string) =>
  system(w).runAsSystem('migration-tooling', (tx) => tx.job.findMany({ where: about(id), orderBy: { createdAt: 'asc' } }));
/** As an administrator deleting the queued job does: nothing settles. */
const dropJobs = (id: string) => system(w).runAsSystem('migration-tooling', (tx) => tx.job.deleteMany({ where: about(id) }));

describe('a capture whose job is gone', () => {
  it('is failed when read, and can be retried', async () => {
    const capture = await start();
    expect((await read(capture.id)).status).toBe('processing');
    await dropJobs(capture.id);
    expect(await read(capture.id)).toMatchObject({ status: 'failed', failureCode: 'IDENTIFY_FAILED' });
    const retried = await call(w, w.home, 'POST', `/captures/${capture.id}/retry`);
    expect(data<Capture>(retried)).toMatchObject({ status: 'processing' });
    expect(await jobsOf(capture.id)).toHaveLength(1);
  });

  it('is retried, given another purpose or saved as a place without being read first', async () => {
    const [retried, switched, saved] = [await start(), await start(), await start({ purpose: 'place', placeId: null })];
    for (const capture of [retried, switched, saved]) await dropJobs(capture.id);
    expect((await call(w, w.home, 'POST', `/captures/${retried.id}/retry`)).statusCode).toBe(201);
    const purpose = await call(w, w.home, 'PATCH', `/captures/${switched.id}`, { purpose: 'place' });
    expect([purpose.statusCode, data<Capture>(purpose).status]).toEqual([200, 'processing']);
    const propertyId = await property(w);
    const accepted = await w.app.inject({
      method: 'POST',
      url: `/api/captures/${saved.id}/accept-place`,
      headers: { authorization: `Bearer ${w.home}`, 'idempotency-key': randomUUID() },
      payload: { propertyId, name: 'Invented shed', kind: 'room' },
    });
    expect([accepted.statusCode, accepted.statusCode === 201 ? '' : accepted.body]).toEqual([201, '']);
  });

  it('is failed when its job settles as failed', async () => {
    const capture = await start();
    const [job] = await jobsOf(capture.id);
    const failed = await system(w).runAsSystem('migration-tooling', (tx) =>
      tx.job.update({ where: { id: job!.id }, data: { status: 'failed' } }),
    );
    await w.app.get(EventEmitter2, { strict: false }).emitAsync(JOB_SETTLED_EVENT, new JobSettledEvent(failed));
    const row = await system(w).runAsSystem('migration-tooling', (tx) => tx.captureSession.findUniqueOrThrow({ where: { id: capture.id } }));
    expect(row).toMatchObject({ status: 'failed', failureCode: 'IDENTIFY_FAILED' });
  });
});

describe('changing where a capture goes', () => {
  it('locks the capture before the place, as accepting does, so the two cannot deadlock', async () => {
    const capture = await start();
    let patched: ReturnType<typeof call> | undefined;
    await system(w).runAsSystem('migration-tooling', async (tx) => {
      // As an accept does: the capture first.
      await tx.$queryRaw`SELECT 1 FROM capture_sessions WHERE id = ${capture.id}::uuid FOR UPDATE`;
      patched = Promise.resolve(call(w, w.home, 'PATCH', `/captures/${capture.id}`, { placeId: shelf }));
      await new Promise((resolve) => setTimeout(resolve, 500));
      // Then the place's property: free while the change waits for the capture.
      await tx.$queryRaw`SELECT 1 FROM properties p JOIN places x ON x.property_id = p.id WHERE x.id = ${shelf}::uuid FOR UPDATE OF p NOWAIT`;
    });
    expect((await patched!).statusCode).toBe(200);
  });
});

describe('questions', () => {
  it('asks the next doubt after an answer', async () => {
    const doubtful = { name: 'Invented clips', categoryId: null, quantity: 6, countIsCertain: false, confidence: 0.4 };
    const capture = await ready([{ ...doubtful, question: questionFor(doubtful) }]);
    const first = capture.proposals[0]!;
    const second = await patch(first, { answer: { optionId: 'hardware' } });
    expect(second).toMatchObject({ status: 'needs_answer', categoryId: 'hardware', question: { text: 'Is this Invented clips?' } });
    const third = await patch(second, { answer: { optionId: 'yes' } });
    expect(third).toMatchObject({ status: 'needs_answer', countIsCertain: false, question: { text: 'How many are there?' } });
    const done = await patch(third, { answer: { optionId: 'count0' } });
    expect(done).toMatchObject({ status: 'ready', countIsCertain: true, question: null });
  });
});

describe('a product archived after matching', () => {
  it('is matched again when read, so the accept goes through', async () => {
    const soap = await product({ name: 'Invented soap', brand: 'Invented Co', model: 'SO-1' });
    const capture = await ready([{ name: 'Soap', brand: 'Invented Co', model: 'SO-1' }, { name: 'Invented rope' }]);
    const [matched] = capture.proposals;
    expect(matched!.productId).toBe(soap.id);
    // Chosen by the person, which a rematch alone would keep.
    await patch(matched!, { productId: soap.id });
    await archive(soap.id);
    const again = await read(capture.id);
    expect(again.proposals[0]).toMatchObject({ status: 'ready', productId: null });
    expect(again.proposals[0]!.editedFields).not.toContain('productId');
  });

  it('does not stop an accept made from an older screen', async () => {
    const wax = await product({ name: 'Invented wax', brand: 'Invented Co', model: 'WA-1' });
    const capture = await ready([{ name: 'Wax', brand: 'Invented Co', model: 'WA-1' }, { name: 'Invented twine' }]);
    await archive(wax.id);
    const done = await accept(capture.id, capture.proposals.map((each) => each.id));
    expect(done.accept.items).toHaveLength(2);
    expect(done.accept.items[0]!.productId).not.toBe(wax.id);
  });
});

describe('a known product kept as assets', () => {
  it('counts its assets as held, and adds another asset whatever the category says', async () => {
    const drill = await product({ name: 'Invented driver', brand: 'Invented Co', model: 'DR-1' });
    await made(w, w.home, '/assets', { productId: drill.id, placeId: shelf });
    const capture = await ready([{ name: 'Driver', brand: 'Invented Co', model: 'DR-1', categoryId: 'supplies' }]);
    expect(capture.proposals[0]).toMatchObject({ trackAs: 'asset', product: { id: drill.id, held: 1 } });
    // One is already on that shelf: a second one is added only when somebody says so.
    const another = await w.app.inject({
      method: 'POST',
      url: `/api/proposals/${capture.proposals[0]!.id}/already-here`,
      headers: { authorization: `Bearer ${w.home}`, 'idempotency-key': randomUUID() },
      payload: { action: 'another' },
    });
    expect(another.statusCode).toBe(200);
    const done = await accept(capture.id, [capture.proposals[0]!.id]);
    expect(done.accept.items[0]).toMatchObject({ productId: drill.id, lotId: null, assetIds: [expect.any(String)] });
  });
});

describe('the purpose', () => {
  it('stays open as a place when every item was rejected', async () => {
    const capture = await ready([{ name: 'Invented crate' }]);
    await call(w, w.home, 'PATCH', `/captures/${capture.id}`, { purpose: 'place' });
    const seen = { names: ['Shed'], kind: 'room' as const, description: null, extraDetails: [], insideOf: null, storageSpots: [] };
    await w.app.get(CaptureResults, { strict: false }).place(org(), capture.id, seen);
    await call(w, w.home, 'PATCH', `/captures/${capture.id}`, { purpose: 'items' });
    await call(w, w.home, 'POST', `/proposals/${capture.proposals[0]!.id}/reject`);
    const switched = await call(w, w.home, 'PATCH', `/captures/${capture.id}`, { purpose: 'place' });
    expect(data<Capture>(switched).status).toBe('ready');
  });

  it('lists as open what still waits, not a capture where nothing was found', async () => {
    const processing = await start();
    const waiting = await ready([{ name: 'Invented bucket' }]);
    const empty = await ready([]);
    const failed = await start();
    await dropJobs(failed.id);
    const open = await get<{ items: Capture[]; total: number }>(w, w.home, '/captures?status=open&pageSize=100');
    const ids = open.items.map((each) => each.id);
    expect(ids).toEqual(expect.arrayContaining([processing.id, waiting.id, failed.id]));
    expect(ids).not.toContain(empty.id);
    expect(open.items.every((each) => ['processing', 'ready', 'failed'].includes(each.status))).toBe(true);
  });

  it('no longer lists a place capture once its photos are gone', async () => {
    const capture = await ready([]);
    await call(w, w.home, 'PATCH', `/captures/${capture.id}`, { purpose: 'place' });
    const seen = { names: ['Shed'], kind: 'room' as const, description: null, extraDetails: [], insideOf: null, storageSpots: [] };
    await w.app.get(CaptureResults, { strict: false }).place(org(), capture.id, seen);
    const listed = async () => (await get<{ items: Capture[] }>(w, w.home, '/captures?status=open&pageSize=100')).items.map((each) => each.id);
    expect(await listed()).toContain(capture.id);
    // What deleting the photo does: the database takes the capture's rows for it.
    await system(w).runAsSystem('migration-tooling', (tx) => tx.capturePhoto.deleteMany({ where: { sessionId: capture.id } }));
    expect(await listed()).not.toContain(capture.id);
  });
});

describe('a photo of the label', () => {
  const send = (proposalId: string, evidenceId = label.id, token = w.home) =>
    call(w, token, 'POST', `/proposals/${proposalId}/label-photo`, { evidenceId });
  const settled = (captureId: string, proposalId: string) =>
    until(
      async () => (await read(captureId)).proposals.find((each) => each.id === proposalId)!,
      (proposal) => proposal.labelReading !== 'reading',
    );

  it('corrects what the person has not, answers the doubt and rematches', async () => {
    const drill = await product({ name: 'Invented drill', brand: 'Invented Tools', model: 'DX-2', categoryId: 'general' });
    const doubtful = { name: 'Invented tool', categoryId: 'general', quantity: 1, countIsCertain: true, confidence: 0.3 };
    const capture = await ready([{ ...doubtful, question: questionFor(doubtful) }, { name: 'Invented mat' }]);
    const [proposal, other] = capture.proposals;
    await patch(proposal!, { brand: 'Typed by hand' });
    reads = seenOnLabel;
    const res = await send(proposal!.id);
    expect(res.statusCode).toBe(200);
    expect(data<Capture>(res).proposals[0]!.labelReading).toBe('reading');
    expect(data<Capture>(res).photos.map((each) => each.isLabel)).toEqual([false, true]);

    const after = await settled(capture.id, proposal!.id);
    expect(after).toMatchObject({
      labelReading: null,
      status: 'ready',
      question: null,
      name: 'Invented drill DX-2',
      brand: 'Typed by hand',
      model: 'DX-2',
    });
    // Its web lookup finishes when it likes.
    expect((await read(capture.id)).proposals[1]).toEqual({ ...other, web: expect.anything() });

    await patch(after, { brand: 'Invented Tools' });
    const done = await accept(capture.id, [proposal!.id]);
    expect(done.accept.items[0]!.productId).toBe(drill.id);
    const links = await system(w).runAsSystem('migration-tooling', (tx) =>
      tx.evidenceLink.findMany({ where: { evidenceId: label.id, productId: drill.id } }),
    );
    expect(links).toHaveLength(1);
  });

  it('is failed when the label cannot be read or the job is gone', async () => {
    const capture = await ready([{ name: 'Invented box' }]);
    const [proposal] = capture.proposals;
    reads = null;
    await send(proposal!.id);
    expect(await settled(capture.id, proposal!.id)).toMatchObject({ labelReading: 'failed', name: 'Invented box' });

    const held = hold(CaptureLabelHandler);
    try {
      expect(data<Capture>(await send(proposal!.id)).proposals[0]!.labelReading).toBe('reading');
      await dropJobs(proposal!.id);
      expect((await read(capture.id)).proposals[0]!.labelReading).toBe('failed');
    } finally {
      held.mockRestore();
    }
  });

  it('is failed when AI is off', async () => {
    const handler = w.app.get(CaptureLabelHandler, { strict: false }) as unknown as { ai?: unknown };
    const real = handler.ai;
    handler.ai = undefined;
    try {
      const capture = await ready([{ name: 'Invented tin' }]);
      await send(capture.proposals[0]!.id);
      expect(await settled(capture.id, capture.proposals[0]!.id)).toMatchObject({ labelReading: 'failed' });
    } finally {
      handler.ai = real;
    }
  });

  it('is refused for another household, its photos and a decided proposal', async () => {
    const capture = await ready([{ name: 'Invented pot' }]);
    const [proposal] = capture.proposals;
    expect((await send(proposal!.id, theirs.id)).statusCode).toBe(404);
    expect((await send(proposal!.id, theirs.id, w.other)).statusCode).toBe(404);
    await call(w, w.home, 'POST', `/proposals/${proposal!.id}/reject`);
    expect((await send(proposal!.id)).statusCode).toBe(409);
    expect((await read(capture.id)).photos).toHaveLength(1);
  });
});
