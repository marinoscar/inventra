// Several photos of one item or of several (#119) on real PostgreSQL, through the
// routes and the queue, with the platform's fake AI provider. Every record is
// invented.
import { randomUUID } from 'node:crypto';

import {
  createAiRuntimeHarness,
  FAKE_TEXT_MODEL_CAPABILITIES,
  HARNESS_MODEL,
  type AiRuntimeHarness,
} from '@marinoscar/platform-api/ai/testing';

import { GROUP_SIZE } from '@app/shared';

import { CaptureResults } from '../../src/domain/capture/capture.results';
import { captureViewSchema } from '../../src/domain/capture/capture.schemas';
import { CaptureIdentifyHandler } from '../../src/domain/capture/identify.job';
import { toProposals } from '../../src/domain/capture/identify.map';
import type { IdentifiedObject } from '../../src/domain/capture/identify.schema';
import { CaptureLabelHandler } from '../../src/domain/capture/label.job';
import { CapturePhotoReread } from '../../src/domain/capture/photo-reread';
import { call, get, keep, keepMany, made, picture, place, property, system, until, world, type Evidence } from '../evidence/harness';
import { data } from '../places/households';
import { hold } from './hold';

const w = world();

let ai: AiRuntimeHarness;
let photos: Evidence[];
let shelf: string;
/** What the fake model answers with. */
let answer: { objects: IdentifiedObject[]; strayPhotos?: Array<{ photo: number; looksLike: string }> } = { objects: [] };

const object = (name: string, seen: number[], changes: Partial<IdentifiedObject> = {}): IdentifiedObject => ({
  photo: seen[0] ?? 1,
  name,
  description: null,
  brand: null,
  model: null,
  category: 'tools',
  attributes: [],
  extraDetails: [],
  quantity: 1,
  countIsCertain: true,
  looks: null,
  usedFor: null,
  alsoCalled: [],
  labelText: null,
  expiresOn: null,
  box: { x: 0.1, y: 0.1, w: 0.5, h: 0.5 },
  confidence: 0.95,
  photos: seen.map((photo) => ({ photo, box: { x: 0.1, y: 0.1, w: 0.5, h: 0.5 } })),
  sources: [],
  maybeSameAs: null,
  ...changes,
});

interface Proposal {
  id: string;
  status: string;
  name: string;
  brand: string | null;
  quantity: number;
  photoId: string | null;
  photos: Array<{ photoId: string; box: unknown }>;
  sources: Array<{ field: string; photoId: string }>;
  photoReading: 'reading' | 'failed' | null;
  question: { kind: string; text: string; photoId?: string; options: Array<{ id: string; label: string }> } | null;
  editedFields: string[];
}
interface Capture {
  id: string;
  subject: string;
  status: string;
  photos: Array<{ id: string; evidenceId: string }>;
  proposals: Proposal[];
  groups: Array<{ id: string }>;
}

beforeAll(async () => {
  ai = createAiRuntimeHarness({
    models: [{ modelId: HARNESS_MODEL, capabilities: { ...FAKE_TEXT_MODEL_CAPABILITIES, inputModalities: ['text', 'image'] } }],
    fake: { responses: () => ({ outputText: JSON.stringify({ showsPlace: false, showsDocument: false, strayPhotos: [], ...answer }) }) },
  });
  const me = data<{ id: string }>(await call(w, w.home, 'GET', '/auth/me'));
  ai.addUserKey(me.id, 'sk-invented', [HARNESS_MODEL]);
  ai.setDefaultModel(me.id, { provider: 'openai', modelId: HARNESS_MODEL });
  for (const runner of [CaptureIdentifyHandler, CapturePhotoReread, CaptureLabelHandler]) {
    Object.assign(w.app.get(runner, { strict: false }), { ai: ai.ai });
  }
  photos = [];
  photos.push(...(await keepMany(w, w.home, 7, 640, 480)));
  shelf = await place(w, await property(w));
});

const read = async (id: string) => {
  const view = await get<Capture>(w, w.home, `/captures/${id}`);
  captureViewSchema.parse(view);
  return view;
};
/** Once identification, and every item read again, has finished. */
const settled = (id: string) =>
  until(
    () => read(id),
    (capture) => capture.status !== 'processing' && capture.proposals.every((proposal) => proposal.photoReading !== 'reading'),
  );

/**
 * A capture of the first `count` photos, identified as `objects`. Over one
 * group's worth, they are handed over as one group saw them all (the fake model
 * cannot tell which group it is asked about; `groups.db.spec.ts` covers groups).
 */
async function capture(count: number, found: typeof answer, subject: 'one' | 'several' = 'several'): Promise<Capture> {
  answer = found;
  const held = count > GROUP_SIZE && subject === 'several' ? hold(CaptureIdentifyHandler) : null;
  try {
    const { id } = await made<Capture>(w, w.home, '/captures', {
      evidenceIds: photos.slice(0, count).map((photo) => photo.id),
      placeId: shelf,
      // Its web lookup would change the view when it likes.
      lookUp: false,
      subject,
    });
    if (held) {
      const view = await read(id);
      const proposals = toProposals({ objects: found.objects }, view.photos.map((photo) => photo.id));
      const [first, ...others] = view.groups;
      const results = w.app.get(CaptureResults, { strict: false });
      await results.ready(org(), id, proposals, {}, null, first!.id);
      for (const group of others) await results.ready(org(), id, [], {}, null, group.id);
    }
    return await settled(id);
  } finally {
    held?.mockRestore();
  }
}

const send = async (method: 'PATCH' | 'PUT' | 'POST', url: string, body?: object): Promise<Capture> => {
  const res = await call(w, w.home, method, url, body);
  expect([url, res.statusCode, res.statusCode < 300 ? '' : res.body]).toEqual([url, res.statusCode < 300 ? res.statusCode : 200, '']);
  const view = data<Capture>(res);
  captureViewSchema.parse(view);
  return view;
};
const move = (id: string, photoId: string, proposalIds: string[], somethingElse?: boolean) =>
  send('PUT', `/captures/${id}/photos/${photoId}/items`, { proposalIds, somethingElse });
const reply = (proposal: Proposal, optionId: string) => send('PATCH', `/proposals/${proposal.id}`, { answer: { optionId } });

const accept = async (captureId: string, proposalIds: string[]) => {
  const res = await w.app.inject({
    method: 'POST',
    url: `/api/captures/${captureId}/accept`,
    headers: { authorization: `Bearer ${w.home}`, 'idempotency-key': randomUUID() },
    payload: { proposalIds },
  });
  expect([res.statusCode, res.statusCode === 201 ? '' : res.body]).toEqual([201, '']);
  return data<{ accept: { id: string; items: Array<{ productId: string; assetIds: string[] }> } }>(res).accept;
};

const org = () => w.households.orgIds[0];
const inventory = () =>
  system(w).runAsSystem('migration-tooling', async (tx) => {
    const where = { orgId: org() };
    return {
      products: await tx.product.count({ where }),
      assets: await tx.asset.count({ where }),
      lots: await tx.stockLot.count({ where }),
      movements: await tx.inventoryMovement.count({ where }),
      links: await tx.evidenceLink.count({ where }),
    };
  });
const linksOf = (productId: string) =>
  system(w).runAsSystem('migration-tooling', async (tx) =>
    (await tx.evidenceLink.findMany({ where: { productId }, select: { evidenceId: true } })).map((link) => link.evidenceId).sort(),
  );

const of = (view: Capture, name: string) => view.proposals.find((proposal) => proposal.name === name)!;
/** The capture photos of a proposal, as numbers from 1. */
const numbers = (view: Capture, proposal: Proposal) =>
  proposal.photos.map((photo) => view.photos.findIndex((each) => each.id === photo.photoId) + 1).sort();

describe('four photos of one item', () => {
  const drill = object('Invented drill', [1], {
    brand: 'Invented Co',
    extraDetails: [{ label: 'Serial number', value: 'HX-0000-EXAMPLE' }],
    sources: [
      { field: 'brand', photo: 3 },
      { field: 'Serial number', photo: 3 },
    ],
  });

  it('are one item that keeps them all, and nothing is in the inventory until it is added', async () => {
    const before = await inventory();
    const view = await capture(4, { objects: [drill] }, 'one');
    expect(view.subject).toBe('one');
    expect(view.proposals).toHaveLength(1);
    const [proposal] = view.proposals;
    expect(numbers(view, proposal!)).toEqual([1, 2, 3, 4]);
    expect(proposal!.photos[0]!.photoId).toBe(proposal!.photoId);
    expect(proposal!.sources).toEqual([
      { field: 'brand', photoId: view.photos[2]!.id },
      { field: 'extra:Serial number', photoId: view.photos[2]!.id },
    ]);
    expect(await inventory()).toEqual(before);

    const done = await accept(view.id, [proposal!.id]);
    const { productId, assetIds } = done.items[0]!;
    const evidence = photos.slice(0, 4).map((photo) => photo.id).sort();
    expect([...new Set(await linksOf(productId))]).toEqual(evidence);
    expect(assetIds).toHaveLength(1);
    expect(done.items[0]).not.toHaveProperty('linkIds');

    await send('POST', `/captures/${view.id}/accepts/${done.id}/undo`);
    expect(await linksOf(productId)).toEqual([]);
    expect((await inventory()).links).toBe(before.links);
  });

  it('drops a typed value from what a photo said', async () => {
    const view = await capture(4, { objects: [drill] }, 'one');
    const after = await send('PATCH', `/proposals/${view.proposals[0]!.id}`, { brand: 'Typed by hand' });
    expect(after.proposals[0]!.sources.map((source) => source.field)).toEqual(['extra:Serial number']);
  });

  it('asks about a photo that shows something else, and keeps or separates it', async () => {
    const found = { objects: [drill], strayPhotos: [{ photo: 4, looksLike: 'a hammer' }] };
    const kept = await capture(4, found, 'one');
    expect(kept.proposals[0]).toMatchObject({
      status: 'needs_answer',
      question: { kind: 'stray_photo', text: 'Photo 4 looks like a hammer. Keep it with the drill?', photoId: kept.photos[3]!.id },
    });
    expect((await call(w, w.home, 'PATCH', `/proposals/${kept.proposals[0]!.id}`, { answer: { other: true } })).statusCode).toBe(400);
    const yes = await reply(kept.proposals[0]!, 'keep');
    expect(yes.proposals[0]).toMatchObject({ status: 'ready', question: null });
    expect(numbers(yes, yes.proposals[0]!)).toEqual([1, 2, 3, 4]);

    const separate = await capture(4, found, 'one');
    answer = { objects: [object('Invented hammer', [1])] };
    await reply(separate.proposals[0]!, 'separate');
    const after = await settled(separate.id);
    expect(after.proposals).toHaveLength(2);
    expect(numbers(after, after.proposals[0]!)).toEqual([1, 2, 3]);
    expect(numbers(after, after.proposals[1]!)).toEqual([4]);
  });
});

describe('several things', () => {
  const found = () => ({
    objects: [object('Invented drill', [1, 2, 3]), object('Invented bulb', [4, 5], { quantity: 8, category: 'lighting' }), object('Invented hammer', [6, 7])],
  });

  it('are three items from seven photos, and a shelf photo may show many', async () => {
    const view = await capture(7, { objects: [object('Invented drill', [1, 7]), object('Invented bulb', [4, 7]), object('Invented hammer', [6, 99])] });
    expect(view.proposals.map((proposal) => numbers(view, proposal))).toEqual([[1, 7], [4, 7], [6]]);
  });

  it('moves a photo, reads both again and keeps what was typed', async () => {
    const view = await capture(7, found());
    const [drill, bulb] = view.proposals;
    await send('PATCH', `/proposals/${drill!.id}`, { name: 'My own drill' });
    answer = { objects: [object('Read again', [1], { brand: 'Newly read' })] };
    const moved = await move(view.id, view.photos[2]!.id, [bulb!.id]);
    expect(moved.proposals.slice(0, 2).map((proposal) => proposal.photoReading)).toEqual(['reading', 'reading']);
    const after = await settled(view.id);
    expect(after.proposals.map((proposal) => numbers(after, proposal))).toEqual([[1, 2], [3, 4, 5], [6, 7]]);
    expect(after.proposals[0]).toMatchObject({ name: 'My own drill', brand: 'Newly read', photoReading: null });
    expect(after.proposals[1]).toMatchObject({ name: 'Read again' });
    // Untouched: not read again.
    expect(after.proposals[2]).toMatchObject({ name: 'Invented hammer', brand: null });

    // The same with the issue's route: the full list of one item's photos.
    const ids = after.photos.map((photo) => photo.id);
    await send('PATCH', `/proposals/${after.proposals[2]!.id}/photos`, { photoIds: [ids[5], ids[6], ids[0]] });
    const again = await settled(view.id);
    expect(again.proposals.map((proposal) => numbers(again, proposal))).toEqual([[2], [3, 4, 5], [1, 6, 7]]);
  });

  it('makes a new item from a photo, and removes a photo without deleting the file', async () => {
    const view = await capture(7, found());
    const [drill] = view.proposals;
    answer = { objects: [object('Invented case', [1])] };
    await move(view.id, view.photos[2]!.id, [], true);
    let after = await settled(view.id);
    expect(after.proposals).toHaveLength(4);
    expect(numbers(after, after.proposals[3]!)).toEqual([3]);
    expect(after.proposals[3]!.name).toBe('Invented case');

    const removed = after.photos[1]!;
    await move(view.id, removed.id, []);
    after = await settled(view.id);
    expect(after.photos.map((photo) => photo.id)).not.toContain(removed.id);
    expect(after.proposals.find((proposal) => proposal.id === drill!.id)!.photos).toHaveLength(1);
    expect((await call(w, w.home, 'GET', `/evidence/${removed.evidenceId}`)).statusCode).toBe(200);
  });

  it('lets an emptied item go, unless something was typed in it', async () => {
    const view = await capture(7, found());
    const [drill, bulb, hammer] = view.proposals;
    await send('PATCH', `/proposals/${hammer!.id}`, { quantity: 2 });
    const gone = await send('PATCH', `/proposals/${bulb!.id}/photos`, { photoIds: [] });
    expect(gone.proposals.map((proposal) => proposal.id)).toEqual([drill!.id, hammer!.id]);
    const asked = await send('PATCH', `/proposals/${hammer!.id}/photos`, { photoIds: [] });
    const emptied = asked.proposals.find((proposal) => proposal.id === hammer!.id)!;
    expect(emptied).toMatchObject({ status: 'needs_answer', quantity: 2, photos: [], question: { kind: 'no_photos' } });
    const kept = await reply(emptied, 'keep');
    expect(kept.proposals[1]).toMatchObject({ status: 'ready', question: null });

    const other = await capture(7, found());
    await send('PATCH', `/proposals/${other.proposals[2]!.id}`, { name: 'Typed' });
    const again = await send('PATCH', `/proposals/${other.proposals[2]!.id}/photos`, { photoIds: [] });
    const done = await reply(of(again, 'Typed'), 'remove');
    expect(done.proposals).toHaveLength(2);
  });

  const hammers = () => ({
    objects: [object('Claw hammer', [1]), object('Claw hammer', [2], { maybeSameAs: 1 }), object('Invented drill', [3])],
  });

  it('asks "One hammer or two?" about one item only; the same one keeps both photos and does not add', async () => {
    const view = await capture(3, hammers());
    expect(view.proposals).toHaveLength(2);
    const [hammer, drill] = view.proposals;
    expect(hammer).toMatchObject({
      quantity: 1,
      status: 'needs_answer',
      question: { kind: 'same_thing', text: 'One hammer or two?', options: [{ id: 'same', label: 'The same one' }, { id: 'two', label: 'Two hammers' }] },
    });
    expect(hammer!.question).not.toHaveProperty('split');
    expect(drill!.status).toBe('ready');
    const same = await reply(hammer!, 'same');
    expect(same.proposals[0]).toMatchObject({ quantity: 1, status: 'ready', question: null, photoReading: null });
    expect(numbers(same, same.proposals[0]!)).toEqual([1, 2]);
  });

  it('splits "Two hammers" into a second item with its own photo', async () => {
    const view = await capture(3, hammers());
    answer = { objects: [object('Claw hammer', [1])] };
    await reply(view.proposals[0]!, 'two');
    const after = await settled(view.id);
    expect(after.proposals.map((proposal) => [proposal.name, proposal.quantity, numbers(after, proposal), proposal.status])).toEqual([
      ['Claw hammer', 1, [1], 'ready'],
      ['Invented drill', 1, [3], 'ready'],
      ['Claw hammer', 1, [2], 'ready'],
    ]);
  });
});

describe('reading again', () => {
  const two = () => ({ objects: [object('Invented drill', [1, 2]), object('Invented saw', [3])] });
  const dropJobs = (subjectId: string) => system(w).runAsSystem('migration-tooling', (tx) => tx.job.deleteMany({ where: { subjectId } }));

  it('is failed when AI is off, and what was there stays', async () => {
    const view = await capture(3, two());
    const runner = w.app.get(CapturePhotoReread, { strict: false }) as unknown as { ai?: unknown };
    runner.ai = undefined;
    try {
      await move(view.id, view.photos[1]!.id, [view.proposals[1]!.id]);
      const after = await settled(view.id);
      expect(after.proposals.map((proposal) => [proposal.name, proposal.photoReading])).toEqual([
        ['Invented drill', 'failed'],
        ['Invented saw', 'failed'],
      ]);
    } finally {
      runner.ai = ai.ai;
    }
  });

  it('is failed when its job is gone, so that it never sticks', async () => {
    const view = await capture(3, two());
    const held = hold(CaptureIdentifyHandler);
    try {
      await move(view.id, view.photos[1]!.id, [view.proposals[1]!.id]);
      for (const proposal of view.proposals) await dropJobs(proposal.id);
      expect((await read(view.id)).proposals.map((proposal) => proposal.photoReading)).toEqual(['failed', 'failed']);
    } finally {
      held.mockRestore();
    }
  });
});

describe('a deleted photo', () => {
  it('leaves an item that has another one, and takes one that has none', async () => {
    const own = [await keep(w, w.home, await picture(500, 500)), await keep(w, w.home, await picture(501, 500))];
    answer = { objects: [object('Invented lamp', [1, 2])] };
    const { id } = await made<Capture>(w, w.home, '/captures', { evidenceIds: own.map((photo) => photo.id), subject: 'one' });
    await settled(id);
    const remove = async (evidenceId: string) =>
      expect((await call(w, w.home, 'DELETE', `/evidence/${evidenceId}?confirm=true`)).statusCode).toBeLessThan(300);
    await remove(own[0]!.id);
    const after = await read(id);
    expect(after.proposals).toHaveLength(1);
    expect(after.proposals[0]!.photoId).toBe(after.photos[0]!.id);
    expect(after.proposals[0]!.photos).toHaveLength(1);
    await remove(own[1]!.id);
    expect((await read(id)).proposals).toEqual([]);
  });
});

describe('one more photo of an item', () => {
  it('is kept with it, and a value it only shows again is not said to come from it', async () => {
    const view = await capture(1, { objects: [object('Invented drill', [1])] }, 'one');
    const extra = await keep(w, w.home, await picture(701, 480));
    answer = { objects: [object('Invented drill', [1], { brand: 'Invented Co' })] };
    await send('POST', `/proposals/${view.proposals[0]!.id}/label-photo`, { evidenceId: extra.id });
    const after = await until(
      () => read(view.id),
      (found) => (found.proposals[0] as Proposal & { labelReading: string | null }).labelReading === null,
    );
    const [drill] = after.proposals;
    expect(drill!.photos).toHaveLength(2);
    expect(drill!.sources).toEqual([{ field: 'brand', photoId: after.photos[1]!.id }]);
  });
});

describe('while photos are being read', () => {
  const two = () => ({ objects: [object('Invented drill', [1, 2]), object('Invented saw', [3])] });

  it('refuses to add the item, and adds nothing', async () => {
    const view = await capture(3, two());
    const held = hold(CaptureIdentifyHandler);
    try {
      await move(view.id, view.photos[1]!.id, [view.proposals[1]!.id]);
      const before = await inventory();
      const res = await w.app.inject({
        method: 'POST',
        url: `/api/captures/${view.id}/accept`,
        headers: { authorization: `Bearer ${w.home}`, 'idempotency-key': randomUUID() },
        payload: { proposalIds: [view.proposals[0]!.id] },
      });
      expect([res.statusCode, res.json().code]).toEqual([409, 'PHOTOS_BEING_READ']);
      expect(await inventory()).toEqual(before);
    } finally {
      held.mockRestore();
    }
  });

  it('reads all of them again when one is added meanwhile', async () => {
    const view = await capture(3, two());
    const [drill, saw] = view.proposals;
    const extra = await keep(w, w.home, await picture(700, 480));
    const held = hold(CaptureIdentifyHandler);
    try {
      await move(view.id, view.photos[1]!.id, [saw!.id]);
      await send('POST', `/proposals/${drill!.id}/label-photo`, { evidenceId: extra.id });
      answer = { objects: [object('Read again', [1])] };
    } finally {
      held.mockRestore();
    }
    // The first reading of the drill was sent one photo; the one queued with the new photo finishes it.
    await system(w).runAsSystem('migration-tooling', (tx) => tx.job.updateMany({ where: { status: 'pending' }, data: { scheduledFor: new Date() } }));
    const after = await settled(view.id);
    const again = after.proposals.find((proposal) => proposal.id === drill!.id)!;
    expect(again).toMatchObject({ name: 'Read again', photoReading: null });
    expect(again.photos).toHaveLength(2);
  });
});

describe('undo', () => {
  it('keeps a photo another standing accept relies on, and removes it with the last one', async () => {
    // Something counted: each accept puts the photo on the product itself.
    const found = { objects: [object('Invented bulb', [1], { category: 'supplies' })] };
    const first = await capture(1, found);
    const one = await accept(first.id, [first.proposals[0]!.id]);
    const { productId } = one.items[0]!;
    // The same photo, added to the same product by a second capture.
    const second = await capture(1, found);
    await send('PATCH', `/proposals/${second.proposals[0]!.id}`, { productId });
    // The same photo again, so it is already here until somebody says it is another one.
    const another = await w.app.inject({
      method: 'POST',
      url: `/api/proposals/${second.proposals[0]!.id}/already-here`,
      headers: { authorization: `Bearer ${w.home}`, 'idempotency-key': randomUUID() },
      payload: { action: 'another' },
    });
    expect(another.statusCode).toBe(200);
    const two = await accept(second.id, [second.proposals[0]!.id]);
    expect(two.items[0]!.productId).toBe(productId);
    expect(two.items[0]).not.toHaveProperty('usedLinkIds');

    await send('POST', `/captures/${first.id}/accepts/${one.id}/undo`);
    expect(await linksOf(productId)).toContain(photos[0]!.id);
    await send('POST', `/captures/${second.id}/accepts/${two.id}/undo`);
    expect(await linksOf(productId)).toEqual([]);
  });
});

describe('isolation', () => {
  it('answers 404 to another household and 403 to a viewer, and changes nothing', async () => {
    const view = await capture(2, { objects: [object('Invented drill', [1]), object('Invented saw', [2])] });
    const [drill] = view.proposals;
    const url = `/captures/${view.id}/photos/${view.photos[0]!.id}/items`;
    const theirs = await call(w, w.other, 'PUT', url, { proposalIds: [] });
    expect(theirs.statusCode).toBe(404);
    expect((await call(w, w.other, 'PATCH', `/proposals/${drill!.id}/photos`, { photoIds: [] })).statusCode).toBe(404);
    expect((await call(w, w.viewer, 'PUT', url, { proposalIds: [] })).statusCode).toBe(403);
    expect((await call(w, w.viewer, 'PATCH', `/proposals/${drill!.id}/photos`, { photoIds: [] })).statusCode).toBe(403);
    // A photo or an item that is not this capture's.
    expect((await call(w, w.home, 'PUT', `/captures/${view.id}/photos/${randomUUID()}/items`, { proposalIds: [] })).statusCode).toBe(404);
    expect((await call(w, w.home, 'PUT', url, { proposalIds: [randomUUID()] })).statusCode).toBe(404);
    expect(await read(view.id)).toEqual(view);
  });
});
