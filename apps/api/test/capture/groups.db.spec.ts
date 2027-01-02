// Many photos at once, reviewed in one place (#120, and the cost of #33), on
// real PostgreSQL through the routes, with the platform's fake AI provider. The
// queued identification jobs are held and run here one by one, so that the order
// they finish in is the test's. Every record is invented.
import { randomUUID } from 'node:crypto';

import { AiError } from '@marinoscar/platform-api/ai';
import {
  createAiRuntimeHarness,
  FAKE_TEXT_MODEL_CAPABILITIES,
  type AiRuntimeHarness,
} from '@marinoscar/platform-api/ai/testing';
import { JOB_SETTLED_EVENT, JobSettledEvent, type Job } from '@marinoscar/platform-api/jobs';
import { NotificationsService } from '@marinoscar/platform-api/notifications';
import { EventEmitter2 } from '@nestjs/event-emitter';

import { CaptureResults } from '../../src/domain/capture/capture.results';
import { captureViewSchema, toReviewViewSchema, type NewProposal } from '../../src/domain/capture/capture.schemas';
import { CaptureIdentifyHandler } from '../../src/domain/capture/identify.job';
import type { IdentifiedObject } from '../../src/domain/capture/identify.schema';
import { CaptureLabelHandler } from '../../src/domain/capture/label.job';
import { CapturePhotoReread } from '../../src/domain/capture/photo-reread';
import { call, get, keep, made, picture, place, property, system, until, world, type Evidence } from '../evidence/harness';
import { data } from '../places/households';
import { hold } from './hold';

const w = world();
/** A model the app's price list knows, so that the real price list prices it. */
const MODEL = 'gpt-6-luna';
const USAGE = { inputTokens: 1000, outputTokens: 500, cachedInputTokens: 200, reasoningTokens: 100 };
/** (800 x 0.10 + 200 x 0.01 + 500 x 0.50) / 1,000,000. */
const ONE_CALL = 0.000332;

let ai: AiRuntimeHarness;
let photos: Evidence[];
let shelf: string;
let box: string;
let held: jest.SpyInstance;
let notified: jest.SpyInstance;
let run: (job: unknown) => Promise<void>;
/** What the model answers with next: objects, or an error to throw. */
let answers: Array<IdentifiedObject[] | Error> = [];
let standing: IdentifiedObject[] = [];

const object = (name: string, changes: Partial<IdentifiedObject> = {}): IdentifiedObject => ({
  photo: 1,
  name,
  description: null,
  brand: null,
  model: null,
  category: 'general',
  attributes: [],
  extraDetails: [],
  quantity: 1,
  countIsCertain: true,
  looks: null,
  usedFor: null,
  alsoCalled: [],
  labelText: null,
  expiresOn: null,
  box: null,
  confidence: 0.95,
  photos: [],
  sources: [],
  maybeSameAs: null,
  ...changes,
});
const drill = object('Cordless drill', { category: 'tools', attributes: [{ key: 'power_source', value: 'battery' }] });

interface Proposal {
  id: string;
  status: string;
  position: number;
  name: string;
  quantity: number;
  categoryId: string | null;
  placeId: string | null;
  editedFields: string[];
  photos: Array<{ photoId: string }>;
  question: { kind: string } | null;
}
interface Capture {
  id: string;
  status: string;
  failureCode: string | null;
  costUsd: number | null;
  photos: Array<{ id: string; evidenceId: string }>;
  proposals: Proposal[];
  groups: Array<{ id: string; position: number; status: string; failureCode: string | null; photoIds: string[] }>;
  progress: { donePhotos: number; totalPhotos: number; found: number };
  notShown: number;
}
type Review = ReturnType<typeof toReviewViewSchema.parse>;

beforeAll(async () => {
  const real = CaptureIdentifyHandler.prototype.process;
  held = hold(CaptureIdentifyHandler);
  run = (job) => real.call(w.app.get(CaptureIdentifyHandler, { strict: false }), job as Job);
  notified = jest.spyOn(w.app.get(NotificationsService, { strict: false }), 'notifyNow').mockResolvedValue(undefined as never);
  ai = createAiRuntimeHarness({
    models: [{ modelId: MODEL, capabilities: { ...FAKE_TEXT_MODEL_CAPABILITIES, inputModalities: ['text', 'image'] } }],
    fake: {
      responses: () => {
        const next = answers.shift() ?? standing;
        if (next instanceof Error) throw next;
        return { outputText: JSON.stringify({ showsPlace: false, objects: next, strayPhotos: [] }), usage: USAGE };
      },
    },
  });
  const me = data<{ id: string }>(await call(w, w.home, 'GET', '/auth/me'));
  ai.addUserKey(me.id, 'sk-invented', [MODEL]);
  ai.setDefaultModel(me.id, { provider: 'openai', modelId: MODEL });
  for (const handler of [CaptureIdentifyHandler, CaptureLabelHandler, CapturePhotoReread]) {
    Object.assign(w.app.get(handler, { strict: false }), { ai: ai.ai });
  }
  photos = [];
  for (let index = 0; index < 36; index += 1) photos.push(await keep(w, w.home, await picture(320 + index, 240)));
  const home = await property(w);
  shelf = await place(w, home);
  box = await place(w, home);
}, 120_000);

beforeEach(() => {
  answers = [];
  standing = [];
  notified.mockClear();
});
afterAll(() => {
  held.mockRestore();
  notified.mockRestore();
});

const org = () => w.households.orgIds[0];
const calls = () => ai.fake.callsTo('responses.create').length;
const read = async (id: string) => {
  const view = await get<Capture>(w, w.home, `/captures/${id}`);
  captureViewSchema.parse(view);
  return view;
};
const start = async (count: number, body: object = {}) => {
  const view = await made<Capture>(w, w.home, '/captures', {
    evidenceIds: photos.slice(0, count).map((photo) => photo.id),
    placeId: shelf,
    ...body,
  });
  captureViewSchema.parse(view);
  return view;
};
/** The queued jobs of a capture, in the order of their groups. */
const jobsOf = async (captureId: string) => {
  const { groups, jobs } = await system(w).runAsSystem('migration-tooling', async (tx) => ({
    groups: await tx.captureGroup.findMany({ where: { sessionId: captureId }, orderBy: { position: 'asc' } }),
    jobs: await tx.job.findMany({ where: { payload: { path: ['sessionId'], equals: captureId } }, orderBy: { createdAt: 'asc' } }),
  }));
  return groups.map((group) => jobs.filter((job) => job.subjectId === group.id).at(-1)!);
};
/** Nobody has the screen open any more. */
const leave = (captureId: string) =>
  system(w).runAsSystem('migration-tooling', (tx) => tx.captureSession.update({ where: { id: captureId }, data: { watchedAt: null } }));

const post = (url: string, payload?: object, token = w.home) =>
  w.app.inject({
    method: 'POST',
    url: `/api${url}`,
    headers: { authorization: `Bearer ${token}`, 'idempotency-key': randomUUID() },
    ...(payload ? { payload } : {}),
  });
const ok = async <T = Capture>(res: ReturnType<typeof post>): Promise<T> => {
  const done = await res;
  expect([done.statusCode < 300, done.statusCode < 300 ? '' : done.body]).toEqual([true, '']);
  return data<T>(done);
};
const accept = (captureId: string, proposalIds: string[]) => post(`/captures/${captureId}/accept`, { proposalIds });
const bulk = (captureId: string, proposalIds: string[], change: object, token = w.home) =>
  post(`/captures/${captureId}/bulk`, { proposalIds, change }, token);
const review = async (query = '', token = w.home): Promise<Review> => {
  const page = await get<Review>(w, token, `/captures/to-review${query}`);
  return toReviewViewSchema.parse(page);
};
const inventory = () =>
  system(w).runAsSystem('migration-tooling', async (tx) => ({
    products: await tx.product.count({ where: { orgId: org() } }),
    assets: await tx.asset.count({ where: { orgId: org() } }),
    lots: await tx.stockLot.count({ where: { orgId: org() } }),
    movements: await tx.inventoryMovement.count({ where: { orgId: org() } }),
  }));
/** Rejects everything left, so that the capture leaves "To review". */
const clear = async (captureId: string) => {
  const view = await read(captureId);
  const open = view.proposals.filter((each) => each.status === 'ready' || each.status === 'needs_answer');
  if (open.length) await ok(bulk(captureId, open.map((each) => each.id), { reject: true }));
};

describe('36 photos', () => {
  it('make 8 groups; one failing keeps the others; review and accept go on while it runs; only the failed one is tried again', async () => {
    const before = await inventory();
    const capture = await start(36);
    expect(capture.status).toBe('processing');
    expect(capture.groups.map((group) => [group.position, group.status, group.photoIds.length])).toEqual(
      [5, 5, 5, 5, 5, 5, 5, 1].map((size, index) => [index + 1, 'waiting', size]),
    );
    expect(capture.progress).toEqual({ donePhotos: 0, totalPhotos: 36, found: 0 });
    const jobs = await jobsOf(capture.id);
    expect(jobs.map((job) => [job.type, job.subjectType])).toEqual(Array(8).fill(['capture.identify', 'capture_group']));
    expect((await review()).items.find((item) => item.id === capture.id)).toMatchObject({ section: 'working', waiting: true });

    answers = [[object('Kettle'), object('Ladder')], new AiError('AI_KEY_REQUIRED', 'No key')];
    await run(jobs[0]);
    await run(jobs[1]);
    let view = await read(capture.id);
    expect(view.status).toBe('processing');
    expect(view.progress).toEqual({ donePhotos: 5, totalPhotos: 36, found: 2 });
    expect(view.groups.slice(0, 2).map((group) => [group.status, group.failureCode])).toEqual([
      ['done', null],
      ['failed', 'AI_KEY_REQUIRED'],
    ]);
    // A failed group needs a hand, although the rest is still running.
    expect((await review()).items.find((item) => item.id === capture.id)).toMatchObject({
      section: 'needs_hand',
      waiting: false,
      failed: { photos: 5, code: 'AI_KEY_REQUIRED' },
    });

    // Edited, rejected and accepted while processing; nothing is in the inventory until added.
    const [kettle, ladder] = view.proposals;
    await ok(post(`/proposals/${ladder!.id}/reject`));
    expect(await inventory()).toEqual(before);
    const added = await ok<{ accept: { id: string }; capture: Capture }>(accept(capture.id, [kettle!.id]));
    expect(added.capture.status).toBe('processing');
    expect((await inventory()).products).toBe(before.products + 1);
    // Everything found so far is decided: still not done.

    answers = [[object('Anvil')]];
    for (const job of jobs.slice(2, 7)) await run(job);
    expect(notified).not.toHaveBeenCalled();
    await leave(capture.id);
    await run(jobs[7]);
    view = await read(capture.id);
    expect(view.status).toBe('ready');
    expect(view.proposals.map((each) => each.position)).toEqual([1, 2, 3]);
    expect(notified).toHaveBeenCalledTimes(1);
    expect(notified.mock.calls[0]![2]).toEqual({ count: 3, captureId: capture.id });

    const before2 = calls();
    const retried = await ok(post(`/captures/${capture.id}/retry`));
    expect([retried.status, retried.groups.map((group) => group.status)]).toEqual([
      'processing',
      ['done', 'waiting', 'done', 'done', 'done', 'done', 'done', 'done'],
    ]);
    const again = await jobsOf(capture.id);
    expect(again[1]!.id).not.toBe(jobs[1]!.id);
    expect(again.filter((job, index) => job.id !== jobs[index]!.id)).toHaveLength(1);
    // The old jobs, delivered again, read nothing: their groups are done.
    await run(jobs[0]);
    answers = [[object('Hammock')]];
    await run(again[1]);
    expect(calls()).toBe(before2 + 1);
    view = await read(capture.id);
    // Listed where its photos were taken, not where it finished.
    expect(view.proposals.map((each) => each.name)).toEqual(['Kettle', 'Ladder', 'Hammock', 'Anvil']);
    expect(view.progress).toEqual({ donePhotos: 36, totalPhotos: 36, found: 4 });
    await clear(capture.id);
  });

  it('keep what was found when the day’s limit is reached part-way', async () => {
    const capture = await start(15);
    const jobs = await jobsOf(capture.id);
    const limit = () => new AiError('AI_RATE_LIMITED', 'Used up', { retryAfterMs: 3_600_000, details: { window: 'day' } });
    answers = [[object('Bucket')], limit(), limit()];
    for (const job of jobs) await run(job);
    let view = await read(capture.id);
    expect(view.status).toBe('ready');
    expect(view.proposals.map((each) => each.name)).toEqual(['Bucket']);
    expect(view.groups.map((group) => group.failureCode)).toEqual([null, 'AI_RATE_LIMITED', 'AI_RATE_LIMITED']);

    // Dismissed: they leave the open work, their photos stay.
    view = await ok(post(`/captures/${capture.id}/dismiss-failed`));
    expect([view.status, view.groups.length, view.photos.length]).toEqual(['ready', 1, 15]);
    expect(view.progress).toEqual({ donePhotos: 5, totalPhotos: 5, found: 1 });
    expect((await post(`/captures/${capture.id}/dismiss-failed`)).statusCode).toBe(409);
    expect((await post(`/captures/${capture.id}/retry`)).statusCode).toBe(409);
    await clear(capture.id);
  });

  it('are failed with the first reason when every group fails, and done once that is dismissed', async () => {
    const capture = await start(7);
    answers = [new AiError('AI_DISABLED', 'Off'), new AiError('AI_KEY_REQUIRED', 'No key')];
    await leave(capture.id);
    for (const job of await jobsOf(capture.id)) await run(job);
    expect(await read(capture.id)).toMatchObject({ status: 'failed', failureCode: 'AI_DISABLED', costUsd: null });
    expect(notified).not.toHaveBeenCalled();
    expect((await review()).items.find((item) => item.id === capture.id)).toMatchObject({
      section: 'needs_hand',
      failed: { photos: 7, code: 'AI_DISABLED' },
    });
    expect(await ok(post(`/captures/${capture.id}/dismiss-failed`))).toMatchObject({ status: 'done', failureCode: null });
    expect((await review()).items.map((item) => item.id)).not.toContain(capture.id);
  });
});

describe('one job per group', () => {
  it('two groups finishing together number their own, and one notification ends it', async () => {
    const capture = await start(10);
    const jobs = await jobsOf(capture.id);
    answers = [[object('Kettle'), object('Ladder')], [object('Anvil'), object('Hammock')]];
    await leave(capture.id);
    await Promise.all(jobs.map((job) => run(job)));
    const view = await read(capture.id);
    expect(view.status).toBe('ready');
    expect(view.proposals.map((each) => each.position)).toEqual([1, 2, 3, 4]);
    expect(notified).toHaveBeenCalledTimes(1);
    await clear(capture.id);
  });

  it('the same job delivered twice, at once or later, gives one set of proposals', async () => {
    const capture = await start(2);
    const [job] = await jobsOf(capture.id);
    standing = [object('Kettle')];
    await Promise.all([run(job), run(job)]);
    const after = calls();
    await run(job);
    expect(calls()).toBe(after);
    expect((await read(capture.id)).proposals).toHaveLength(1);
    await clear(capture.id);
  });

  it('only the group whose job is gone is failed, when read or when the job settles', async () => {
    const capture = await start(12);
    const jobs = await jobsOf(capture.id);
    await system(w).runAsSystem('migration-tooling', (tx) => tx.job.delete({ where: { id: jobs[0]!.id } }));
    let view = await read(capture.id);
    expect([view.status, view.groups.map((group) => group.status)]).toEqual(['processing', ['failed', 'waiting', 'waiting']]);

    const failed = await system(w).runAsSystem('migration-tooling', (tx) => tx.job.update({ where: { id: jobs[1]!.id }, data: { status: 'failed' } }));
    await w.app.get(EventEmitter2, { strict: false }).emitAsync(JOB_SETTLED_EVENT, new JobSettledEvent(failed));
    const groups = await system(w).runAsSystem('migration-tooling', (tx) =>
      tx.captureGroup.findMany({ where: { sessionId: capture.id }, orderBy: { position: 'asc' } }),
    );
    expect(groups.map((group) => group.status)).toEqual(['failed', 'failed', 'waiting']);

    // "To review" notices a job that is gone, too.
    await system(w).runAsSystem('migration-tooling', (tx) => tx.job.delete({ where: { id: jobs[2]!.id } }));
    expect((await review()).items.find((item) => item.id === capture.id)).toMatchObject({ section: 'needs_hand', failed: { photos: 12 } });
    view = await read(capture.id);
    expect([view.status, view.failureCode]).toEqual(['failed', 'IDENTIFY_FAILED']);
    await ok(post(`/captures/${capture.id}/dismiss-failed`));
  });

  it('a job queued before groups, naming only the capture, still finishes it', async () => {
    const capture = await start(3);
    const [queued] = await jobsOf(capture.id);
    const legacy = await system(w).runAsSystem('migration-tooling', (tx) =>
      tx.job.update({
        where: { id: queued!.id },
        data: { subjectType: 'capture_session', subjectId: capture.id, payload: { sessionId: capture.id, orgId: org() } },
      }),
    );
    expect((await read(capture.id)).status).toBe('processing');
    standing = [object('Kettle')];
    await run(legacy);
    expect(await read(capture.id)).toMatchObject({ status: 'ready', groups: [{ status: 'done' }] });
    await clear(capture.id);
  });

  it('a photo deleted while its group is read takes what was seen only in it', async () => {
    const capture = await start(2);
    const results = w.app.get(CaptureResults, { strict: false });
    const group = await results.claim(org(), capture.id, capture.groups[0]!.id);
    const [first, second] = group!.photos;
    await system(w).runAsSystem('migration-tooling', (tx) => tx.capturePhoto.delete({ where: { id: second!.id } }));
    const seen = (name: string, photoId: string): NewProposal => ({ name, photoId, photos: [{ photoId, box: null }] });
    await results.ready(org(), capture.id, [seen('Kettle', first!.id), seen('Ladder', second!.id)], {}, null, group!.id);
    expect((await read(capture.id)).proposals.map((each) => each.name)).toEqual(['Kettle']);
    await clear(capture.id);
  });
});

describe('the same thing in two groups', () => {
  /** Two groups of five, the second finishing first when `reversed`. */
  async function two(first: IdentifiedObject[], second: IdentifiedObject[], reversed = false) {
    const capture = await start(10);
    const jobs = await jobsOf(capture.id);
    answers = reversed ? [second, first] : [first, second];
    for (const job of reversed ? [...jobs].reverse() : jobs) await run(job);
    return read(capture.id);
  }

  it('the same drill asks "One or two?", counts are not added, and "Two" separates them', async () => {
    for (const reversed of [false, true]) {
      const view = await two([drill], [drill], reversed);
      expect(view.proposals).toEqual([
        expect.objectContaining({ status: 'needs_answer', quantity: 1, question: expect.objectContaining({ kind: 'same_thing' }) }),
      ]);
      expect(view.proposals[0]!.photos).toHaveLength(2);
      const split = await ok(
        w.app.inject({ method: 'PATCH', url: `/api/proposals/${view.proposals[0]!.id}`, headers: { authorization: `Bearer ${w.home}` }, payload: { answer: { optionId: 'two' } } }),
      );
      expect(split.proposals).toHaveLength(2);
      await system(w).runAsSystem('migration-tooling', (tx) => tx.proposal.deleteMany({ where: { sessionId: view.id } }));
    }
  });

  it('a brand and model number makes them one, never adding the counts, and never into a decided one', async () => {
    const saw = (quantity: number) => object('Saw', { brand: 'Invented Co', model: 'SW-9', quantity });
    const view = await two([saw(2)], [saw(3)]);
    expect(view.proposals).toEqual([expect.objectContaining({ status: 'ready', quantity: 3, question: null })]);
    expect(view.proposals[0]!.photos).toHaveLength(2);
    await clear(view.id);

    const capture = await start(10);
    const jobs = await jobsOf(capture.id);
    standing = [saw(1)];
    await run(jobs[0]);
    await ok(post(`/proposals/${(await read(capture.id)).proposals[0]!.id}/reject`));
    await run(jobs[1]);
    expect((await read(capture.id)).proposals.map((each) => each.status)).toEqual(['rejected', 'ready']);
    await clear(capture.id);
  });

  it('a brand and model makes them one whatever is asked about either, and the question stays', async () => {
    const saw = (changes: Partial<IdentifiedObject> = {}) => object('Saw', { brand: 'Invented Co', model: 'SW-9', ...changes });
    const unsure = saw({ confidence: 0.4 });
    for (const [first, second] of [
      [unsure, saw()],
      [saw(), unsure],
    ]) {
      const view = await two([first!], [second!]);
      expect(view.proposals).toHaveLength(1);
      expect(view.proposals[0]!.photos).toHaveLength(2);
      // The earlier one is kept, with what it asked.
      expect(view.proposals[0]!.question?.kind ?? null).toBe(first === unsure ? 'choice' : null);
      await clear(view.id);
    }
  });

  it('"Two" gives the first one its own count back', async () => {
    const bulb = (quantity: number) => object('LED bulb', { category: 'lighting', attributes: [{ key: 'base', value: 'E26' }], quantity });
    const view = await two([bulb(2)], [bulb(5)]);
    expect(view.proposals).toEqual([expect.objectContaining({ status: 'needs_answer', quantity: 5 })]);
    const split = await ok(
      w.app.inject({ method: 'PATCH', url: `/api/proposals/${view.proposals[0]!.id}`, headers: { authorization: `Bearer ${w.home}` }, payload: { answer: { optionId: 'two' } } }),
    );
    expect(split.proposals.map((each) => each.quantity)).toEqual([2, 5]);
    await system(w).runAsSystem('migration-tooling', (tx) => tx.proposal.deleteMany({ where: { sessionId: view.id } }));
  });
});

describe('while it is still being looked at', () => {
  const put = (captureId: string, photoId: string, payload: object) =>
    w.app.inject({ method: 'PUT', url: `/api/captures/${captureId}/photos/${photoId}/items`, headers: { authorization: `Bearer ${w.home}` }, payload });

  it('a photo of a finished group can be moved, not one still to be read', async () => {
    const capture = await start(10);
    const jobs = await jobsOf(capture.id);
    answers = [[object('Kettle'), object('Ladder', { photo: 2 })]];
    await run(jobs[0]);
    const view = await read(capture.id);
    const [kettle, ladder] = view.proposals;

    const early = await put(capture.id, capture.photos[5]!.id, { proposalIds: [kettle!.id] });
    expect([early.statusCode, early.json().code]).toEqual([409, 'PHOTOS_BEING_READ']);
    const moved = await ok(put(capture.id, ladder!.photos[0]!.photoId, { proposalIds: [kettle!.id, ladder!.id] }));
    expect(moved.status).toBe('processing');
    expect(moved.proposals[0]!.photos).toHaveLength(2);
    await run(jobs[1]);
    await clear(capture.id);
  });

  it('the looking that a lost job ends is still announced', async () => {
    const capture = await start(6);
    const jobs = await jobsOf(capture.id);
    standing = [object('Kettle')];
    await run(jobs[0]);
    await leave(capture.id);
    const failed = await system(w).runAsSystem('migration-tooling', (tx) => tx.job.update({ where: { id: jobs[1]!.id }, data: { status: 'failed' } }));
    await w.app.get(EventEmitter2, { strict: false }).emitAsync(JOB_SETTLED_EVENT, new JobSettledEvent(failed));
    expect(notified).toHaveBeenCalledTimes(1);
    expect(notified.mock.calls[0]![2]).toEqual({ count: 1, captureId: capture.id });
    await clear(capture.id);
    await ok(post(`/captures/${capture.id}/dismiss-failed`));
  });
});

/** A capture of 25 photos with 200 things, handed over group by group. */
async function full(change: (name: string, index: number) => NewProposal = (name) => ({ name })): Promise<Capture> {
  const capture = await start(25);
  const results = w.app.get(CaptureResults, { strict: false });
  for (const [g, group] of capture.groups.entries()) {
    const photoId = group.photoIds[0]!;
    const found = Array.from({ length: 40 }, (_, i) => ({ photoId, ...change(`Thing ${capture.id.slice(0, 4)} ${1000 + g * 40 + i}`, g * 40 + i) }));
    expect(await results.ready(org(), capture.id, found, { model: MODEL, costUsd: 0.001 }, null, group.id)).toBeTruthy();
  }
  return read(capture.id);
}

describe('add many', () => {
  it('adds 200 at once within the transaction’s limit, and one undo reverses the whole press', async () => {
    const view = await full();
    expect([view.proposals.length, view.notShown, view.costUsd]).toEqual([200, 0, 0.005]);
    const before = await inventory();
    const ids = view.proposals.map((each) => each.id);
    let started = Date.now();
    const done = await ok<{ accept: { id: string; items: unknown[] }; capture: Capture }>(accept(view.id, ids));
    const accepting = Date.now() - started;
    expect(done.accept.items).toHaveLength(200);
    expect(done.capture.status).toBe('done');
    started = Date.now();
    const undone = await ok(post(`/captures/${view.id}/accepts/${done.accept.id}/undo`));
    const undoing = Date.now() - started;
    process.stdout.write(`200 items: accepted in ${accepting} ms, undone in ${undoing} ms\n`);
    expect([accepting < 60_000, undoing < 60_000]).toEqual([true, true]);
    expect(undone.status).toBe('ready');
    expect(undone.proposals.every((each) => each.status === 'ready')).toBe(true);
    const after = await inventory();
    const active = await system(w).runAsSystem('migration-tooling', (tx) => tx.product.count({ where: { orgId: org(), archivedAt: null, name: { startsWith: `Thing ${view.id.slice(0, 4)}` } } }));
    expect([active, after.lots >= before.lots]).toEqual([0, true]);
    await clear(view.id);
  }, 180_000);

  it('adds none when one cannot be added, and names it', async () => {
    const view = await full((name, index) => (index === 120 ? { name, trackAs: 'asset', quantity: 41 } : { name }));
    const before = await inventory();
    const bad = view.proposals[120]!;
    const res = await accept(view.id, view.proposals.map((each) => each.id));
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: 'CAPTURE_ASSET_QUANTITY', details: { proposalId: bad.id } });
    expect(await inventory()).toEqual(before);
    expect((await read(view.id)).proposals.every((each) => each.status === 'ready')).toBe(true);
    // A refusal from below the context names it too.
    const gone = await place(w, await property(w));
    await ok(w.app.inject({ method: 'PATCH', url: `/api/proposals/${bad.id}`, headers: { authorization: `Bearer ${w.home}` }, payload: { placeId: gone, quantity: 1 } }));
    await ok(post(`/places/${gone}/archive`));
    const refused = await accept(view.id, [view.proposals[0]!.id, bad.id]);
    expect(refused.statusCode).toBeGreaterThanOrEqual(400);
    expect(refused.json()).toMatchObject({ details: { proposalId: bad.id } });
    expect(await inventory()).toEqual(before);
    await clear(view.id);
  }, 180_000);

  it('shows at most 200 and says how many more there were', async () => {
    const capture = await start(36);
    const results = w.app.get(CaptureResults, { strict: false });
    for (const [g, group] of capture.groups.entries()) {
      const found = Array.from({ length: 30 }, (_, i) => ({ name: `Over ${2000 + g * 30 + i}` }));
      await results.ready(org(), capture.id, found, {}, null, group.id);
    }
    const view = await read(capture.id);
    expect([view.proposals.length, view.notShown, view.status]).toEqual([200, 40, 'ready']);
    await clear(capture.id);
  }, 120_000);

  it('sets a place or a category on many, or rejects them, all or nothing', async () => {
    const capture = await start(2);
    answers = [[object('Kettle'), object('Ladder'), object('Anvil')]];
    for (const job of await jobsOf(capture.id)) await run(job);
    let view = await read(capture.id);
    const ids = view.proposals.map((each) => each.id);
    view = await ok(bulk(capture.id, ids, { placeId: box }));
    expect(view.proposals.map((each) => [each.placeId, each.editedFields])).toEqual(Array(3).fill([box, ['placeId']]));
    view = await ok(bulk(capture.id, ids, { categoryId: 'tools' }));
    expect(view.proposals.map((each) => each.categoryId)).toEqual(['tools', 'tools', 'tools']);
    view = await ok(bulk(capture.id, ids.slice(0, 1), { reject: true }));
    expect(view.proposals[0]!.status).toBe('rejected');

    const refused = await bulk(capture.id, ids, { placeId: null });
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({ code: 'PROPOSAL_STATE', details: { proposalId: ids[0] } });
    expect((await read(capture.id)).proposals.map((each) => each.placeId)).toEqual([box, box, box]);
    expect((await bulk(capture.id, [ids[1]!, randomUUID()], { reject: true })).statusCode).toBe(404);
    expect((await bulk(capture.id, ids.slice(1), { categoryId: 'no-such' })).statusCode).toBe(400);
    expect((await bulk(capture.id, [], { reject: true })).statusCode).toBe(400);
    expect((await bulk(capture.id, ids.slice(1), { reject: true }, w.viewer)).statusCode).toBe(403);
    view = await ok(bulk(capture.id, ids.slice(1), { reject: true }));
    expect(view.status).toBe('done');
  });
});

describe('to review', () => {
  it('lists the open batches by section, newest first, paged, and filtered by place', async () => {
    const handOver = async (count: number, placeId = shelf) => {
      const capture = await start(count, { placeId });
      answers = [[object('Kettle'), object('Ladder', { countIsCertain: false })]];
      standing = [];
      for (const job of await jobsOf(capture.id)) await run(job);
      return capture.id;
    };
    const older = await handOver(2);
    const newer = await handOver(6, box);
    const working = (await start(1)).id;
    const broken = await start(1);
    answers = [new AiError('AI_KEY_REQUIRED', 'No key')];
    for (const job of await jobsOf(broken.id)) await run(job);
    const empty = await start(1);
    for (const job of await jobsOf(empty.id)) await run(job);

    const all = await review('?pageSize=100');
    expect(all.items.map((item) => [item.id, item.section])).toEqual([
      [newer, 'ready'],
      [older, 'ready'],
      [working, 'working'],
      [broken.id, 'needs_hand'],
    ]);
    expect([all.total, all.totalPages, all.readyCount]).toEqual([4, 1, 2]);
    expect(all.items[0]).toMatchObject({
      purpose: 'items',
      subject: 'several',
      photoCount: 6,
      title: 'Kettle',
      counts: { total: 2, open: 2, ready: 1, questions: 1, accepted: 0 },
      progress: { donePhotos: 6, totalPhotos: 6, found: 2 },
      failed: null,
      waiting: false,
    });
    expect(all.items[0]!.cover?.evidenceId).toBe(photos[0]!.id);
    expect(all.items[0]!.place?.id).toBe(box);

    const pages = [await review('?pageSize=3'), await review('?pageSize=3&page=2'), await review('?pageSize=3&page=3')];
    expect(pages.map((page) => page.items.map((item) => item.id))).toEqual([[newer, older, working], [broken.id], []]);
    expect(pages[1]).toMatchObject({ total: 4, totalPages: 2, readyCount: 2 });
    expect((await review(`?placeId=${box}`)).items.map((item) => item.id)).toEqual([newer]);

    // `status=open` is the same set.
    const open = await get<{ items: Capture[] }>(w, w.home, '/captures?status=open&pageSize=100');
    expect(open.items.map((item) => item.id).sort()).toEqual(all.items.map((item) => item.id).sort());

    // Another household sees and changes nothing.
    expect((await review('', w.other)).items).toEqual([]);
    const ids = (await read(older)).proposals.map((each) => each.id);
    expect((await bulk(older, ids, { reject: true }, w.other)).statusCode).toBe(404);
    for (const action of ['retry', 'dismiss-failed']) {
      expect((await post(`/captures/${broken.id}/${action}`, undefined, w.other)).statusCode).toBe(404);
    }
    const theirs = await system(w).runAsSystem('migration-tooling', (tx) => tx.captureGroup.count({ where: { orgId: w.households.orgIds[1] } }));
    expect(theirs).toBe(0);
  });
});

describe('what it cost', () => {
  it('is kept from the app’s price list for each group and every later reading', async () => {
    const capture = await start(6);
    standing = [object('Kettle')];
    for (const job of await jobsOf(capture.id)) await run(job);
    let view = await read(capture.id);
    expect(view.costUsd).toBeCloseTo(2 * ONE_CALL, 6);
    const groups = await system(w).runAsSystem('migration-tooling', (tx) => tx.captureGroup.findMany({ where: { sessionId: capture.id } }));
    expect(groups.map((group) => [group.model, group.costUsd?.toNumber()])).toEqual(Array(2).fill([MODEL, ONE_CALL]));

    await ok(post(`/proposals/${view.proposals[0]!.id}/label-photo`, { evidenceId: photos[10]!.id }));
    view = await until(
      () => read(capture.id),
      (each) => each.costUsd! > 2 * ONE_CALL + 0.0001,
    );
    expect(view.costUsd).toBeCloseTo(3 * ONE_CALL, 6);
    await clear(capture.id);
  });

  it('is kept for a reading that found nothing, too', async () => {
    const capture = await start(2);
    answers = [[object('Kettle')]];
    const [job] = await jobsOf(capture.id);
    await run(job);
    const view = await read(capture.id);
    await ok(
      w.app.inject({
        method: 'PUT',
        url: `/api/captures/${capture.id}/photos/${capture.photos[1]!.id}/items`,
        headers: { authorization: `Bearer ${w.home}` },
        payload: { proposalIds: [view.proposals[0]!.id] },
      }),
    );
    const reread = await system(w).runAsSystem('migration-tooling', (tx) => tx.job.findFirstOrThrow({ where: { subjectId: view.proposals[0]!.id } }));
    await run(reread);
    expect((await read(capture.id)).costUsd).toBeCloseTo(2 * ONE_CALL, 6);
    await clear(capture.id);
  });
});
