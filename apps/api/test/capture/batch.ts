// What the specs of many photos at once share: a household's photos, already
// kept, and the calls on a capture of them. The queued identification jobs are
// held, and run by the test one by one.
import { randomUUID } from 'node:crypto';

import type { Job } from '@marinoscar/platform-api/jobs';

import { captureViewSchema } from '../../src/domain/capture/capture.schemas';
import { CaptureIdentifyHandler } from '../../src/domain/capture/identify.job';
import { get, keepMany, made, place, property, system, type Evidence, type World } from '../evidence/harness';
import { data } from '../places/households';
import { hold } from './hold';

export interface Proposal {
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
export interface Capture {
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

/** Call it after `world()`, whose household the photos belong to. */
export function batch(w: World, photoCount: number) {
  const photos: Evidence[] = [];
  let shelf = '';
  let held: jest.SpyInstance;
  const real = CaptureIdentifyHandler.prototype.process;

  beforeAll(async () => {
    held = hold(CaptureIdentifyHandler);
    photos.push(...(await keepMany(w, w.home, photoCount)));
    shelf = await place(w, await property(w));
  }, 120_000);
  afterAll(() => held?.mockRestore());

  const run = (job: unknown): Promise<void> => real.call(w.app.get(CaptureIdentifyHandler, { strict: false }), job as Job);
  const org = () => w.households.orgIds[0];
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

  return {
    photos,
    /** Where a capture's things go unless it says otherwise; known once the tests run. */
    get shelf() {
      return shelf;
    },
    run,
    org,
    read,
    start,
    post,
    ok,
    accept,
    bulk,
    inventory,
    clear,
  };
}
