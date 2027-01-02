// Capturing and accepting on real PostgreSQL, as an ordinary role, with two
// households. The identification job is replaced here and the proposals are
// handed to `CaptureResults`, as it does (`identify.db.spec.ts` runs the job).
// Every record is invented.
import { randomUUID } from 'node:crypto';

import { captureViewSchema, acceptViewSchema, type NewProposal } from '../../src/domain/capture/capture.schemas';
import { CaptureResults } from '../../src/domain/capture/capture.results';
import { CaptureIdentifyHandler } from '../../src/domain/capture/identify.job';
import { call, get, keep, made, picture, place, property, system, until, world, type Evidence } from '../evidence/harness';
import { data } from '../places/households';
import { hold } from './hold';

const w = world();

let identify: jest.SpyInstance;
let photo: Evidence;
let shelf: string;
let otherShelf: string;

interface Proposal {
  id: string;
  status: string;
  position: number;
  name: string;
  trackAs: string;
  productId: string | null;
  product: { id: string; held: number } | null;
  question: { options: Array<{ id: string }> } | null;
  editedFields: string[];
  accepted: { productId: string; lotId: string | null; assetIds: string[]; movementId: string | null; acceptId: string } | null;
}
interface Capture {
  id: string;
  status: string;
  failureCode: string | null;
  placeId: string | null;
  place: { path: string[] } | null;
  photos: Array<{ id: string; evidenceId: string; picture: { urls: Record<string, string | null> } | null }>;
  proposals: Proposal[];
  accepts: Array<{ id: string; proposalIds: string[]; undoneAt: string | null }>;
}
interface Accepted {
  accept: { id: string; items: Array<{ proposalId: string; productId: string; lotId: string | null; assetIds: string[] }> };
  capture: Capture;
}

beforeAll(async () => {
  identify = hold(CaptureIdentifyHandler);
  photo = await keep(w, w.home, await picture(800, 600));
  const home = await property(w);
  shelf = await place(w, home);
  otherShelf = await place(w, home);
});

afterAll(() => identify.mockRestore());

const results = () => w.app.get(CaptureResults, { strict: false });

const start = async (placeId: string | null = shelf) =>
  made<Capture>(w, w.home, '/captures', { evidenceIds: [photo.id], placeId });

/** A capture with these proposals, ready for review. */
async function ready(found: Array<Partial<NewProposal> & { name: string }>, placeId: string | null = shelf): Promise<Capture> {
  const capture = await start(placeId);
  const photoId = capture.photos[0]!.id;
  const saved = await results().ready(
    w.households.orgIds[0],
    capture.id,
    found.map((each) => ({ photoId, ...each })),
    { model: 'invented-model', costUsd: 0.0012 },
  );
  expect(saved).toBeTruthy();
  return get<Capture>(w, w.home, `/captures/${capture.id}`);
}

const accept = (captureId: string, payload: object, key: string | null = randomUUID(), token = w.home) =>
  w.app.inject({
    method: 'POST',
    url: `/api/captures/${captureId}/accept`,
    headers: { authorization: `Bearer ${token}`, ...(key ? { 'idempotency-key': key } : {}) },
    payload,
  });

const ok = async (res: ReturnType<typeof accept>): Promise<Accepted> => {
  const done = await res;
  expect([done.statusCode, done.statusCode === 201 ? '' : done.body]).toEqual([201, '']);
  acceptViewSchema.parse(data(done));
  return data<Accepted>(done);
};
const codeOf = (res: { json: () => unknown }) => (res.json() as { code: string }).code;

const inventory = async (token = w.home) =>
  (await get<{ items: Array<{ name: string; totalQuantity: number }> }>(w, token, '/inventory?pageSize=100')).items;
const named = async (name: string) => (await inventory()).filter((item) => item.name === name);
const productsNamed = (name: string) =>
  system(w).runAsSystem('migration-tooling', (tx) => tx.product.findMany({ where: { name, orgId: w.households.orgIds[0] } }));
const ids = (capture: Capture) => capture.proposals.map((proposal) => proposal.id);

describe('a capture', () => {
  it('starts processing with its job queued, and shows its photo', async () => {
    const capture = await start();
    captureViewSchema.parse(capture);
    expect(capture).toMatchObject({ status: 'processing', placeId: shelf, proposals: [], accepts: [] });
    expect(capture.photos).toHaveLength(1);
    expect(capture.photos[0]!.picture!.urls['960']).toEqual(expect.any(String));
    const jobs = await system(w).runAsSystem('migration-tooling', (tx) =>
      tx.job.findMany({ where: { type: 'capture.identify', payload: { path: ['sessionId'], equals: capture.id } }, select: { orgId: true } }),
    );
    expect(jobs).toEqual([{ orgId: w.households.orgIds[0] }]);
  });

  it('is handed its proposals once, however often identification runs', async () => {
    const capture = await ready([{ name: 'Invented flour', expiresOn: '2027-01-09' }]);
    expect(capture).toMatchObject({ status: 'ready', model: 'invented-model', costUsd: 0.0012 });
    expect(await results().ready(w.households.orgIds[0], capture.id, [{ name: 'Invented flour' }])).toBeNull();
    const again = await get<Capture>(w, w.home, `/captures/${capture.id}`);
    expect(again.proposals).toHaveLength(1);
    const listed = await get<{ items: Capture[]; total: number }>(w, w.home, '/captures?status=ready&pageSize=100');
    expect(listed.items.map((each) => each.id)).toContain(capture.id);
  });

  it('says so when AI is off, and only a failed one is retried', async () => {
    identify.mockRestore();
    try {
      const capture = await start();
      const failed = await until(
        () => get<Capture>(w, w.home, `/captures/${capture.id}`),
        (each) => each.status !== 'processing',
      );
      expect(failed).toMatchObject({ status: 'failed', failureCode: 'AI_DISABLED' });
      identify = hold(CaptureIdentifyHandler);
      const retried = await call(w, w.home, 'POST', `/captures/${capture.id}/retry`);
      expect(retried.statusCode).toBe(201);
      expect(data<Capture>(retried)).toMatchObject({ status: 'processing', failureCode: null });
      const twice = await call(w, w.home, 'POST', `/captures/${capture.id}/retry`);
      expect([twice.statusCode, codeOf(twice)]).toEqual([409, 'CAPTURE_STATE']);
    } finally {
      identify.mockRestore();
      identify = hold(CaptureIdentifyHandler);
    }
  });
});

describe('accepting', () => {
  it('adds the item with its stock, photo and region, marking untouched values suggested', async () => {
    const capture = await ready([
      {
        name: 'Invented tomato sauce',
        brand: 'Invented Foods',
        description: 'A jar',
        categoryId: 'lighting',
        attributes: { base: 'E26', power: 8 },
        quantity: 3,
        box: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 },
      },
    ]);
    const [proposal] = capture.proposals;
    const edited = await call(w, w.home, 'PATCH', `/proposals/${proposal!.id}`, { brand: 'Invented Pantry', attributes: { base: 'E26', power: 9 } });
    expect(edited.statusCode).toBe(200);
    expect(data<Capture>(edited).proposals[0]!.editedFields.sort()).toEqual(['attributes.power', 'brand']);

    const done = await ok(accept(capture.id, { proposalIds: [proposal!.id] }));
    const [item] = done.accept.items;
    expect(done.capture.status).toBe('done');
    expect(done.capture.proposals[0]).toMatchObject({ status: 'accepted', accepted: { productId: item!.productId, lotId: item!.lotId } });

    const product = await get<{
      totalQuantity: number;
      brand: string;
      lots: Array<{ placeId: string }>;
      facts: Array<{ field: string; source: string; productId: string | null; lotId: string | null }>;
    }>(w, w.home, `/products/${item!.productId}`);
    expect(product).toMatchObject({ totalQuantity: 3, brand: 'Invented Pantry' });
    expect(product.lots[0]!.placeId).toBe(shelf);
    const source = (field: string, ofLot = false) =>
      product.facts.find((fact) => fact.field === field && Boolean(fact.lotId) === ofLot)?.source;
    expect({
      brand: source('brand'),
      power: source('attributes.power'),
      base: source('attributes.base'),
      name: source('name'),
      description: source('description'),
      quantity: source('quantity', true),
      place: source('placeId', true),
    }).toEqual({
      brand: 'stated',
      power: 'stated',
      base: 'inferred',
      name: 'inferred',
      description: 'inferred',
      quantity: 'inferred',
      place: 'stated',
    });

    const evidence = await get<{ links: Array<{ productId: string | null; movementId: string | null; isMain: boolean }> }>(w, w.home, `/evidence/${photo.id}`);
    const links = await system(w).runAsSystem('migration-tooling', (tx) =>
      tx.evidenceLink.findMany({ where: { productId: item!.productId } }),
    );
    expect(links).toMatchObject([{ evidenceId: photo.id, region: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 }, isMain: true }]);
    expect(evidence.links.some((link) => link.movementId)).toBe(true);
    const history = await get<{ items: Array<{ kind: string; via: string }> }>(w, w.home, `/movements?productId=${item!.productId}`);
    expect(history.items).toMatchObject([{ kind: 'receive', via: 'capture' }]);
  });

  it('answers the same key again and creates one item, and refuses the key for something else', async () => {
    const capture = await ready([{ name: 'Invented once' }, { name: 'Invented other' }]);
    const [first, second] = ids(capture);
    const key = randomUUID();
    const done = await ok(accept(capture.id, { proposalIds: [first] }, key));
    const replay = await ok(accept(capture.id, { proposalIds: [first] }, key));
    expect(replay.accept).toEqual(done.accept);
    expect(await named('Invented once')).toMatchObject([{ totalQuantity: 1 }]);
    expect(await productsNamed('Invented once')).toHaveLength(1);

    const other = await accept(capture.id, { proposalIds: [second] }, key);
    expect([other.statusCode, codeOf(other)]).toEqual([409, 'IDEMPOTENCY_KEY_REUSED']);
    const none = await accept(capture.id, { proposalIds: [second] }, null);
    expect([none.statusCode, codeOf(none)]).toEqual([400, 'IDEMPOTENCY_KEY_REQUIRED']);
    const decided = await accept(capture.id, { proposalIds: [first] });
    expect([decided.statusCode, codeOf(decided)]).toEqual([409, 'PROPOSAL_STATE']);
  });

  it('lets one of two people at once add it', async () => {
    const capture = await ready([{ name: 'Invented contested' }]);
    const both = await Promise.all([accept(capture.id, { proposalIds: ids(capture) }), accept(capture.id, { proposalIds: ids(capture) })]);
    expect(both.map((res) => res.statusCode).sort()).toEqual([201, 409]);
    expect(await named('Invented contested')).toMatchObject([{ totalQuantity: 1 }]);
  });

  it('answers both when the same key is sent twice at once', async () => {
    const capture = await ready([{ name: 'Invented doubled' }]);
    const key = randomUUID();
    const both = await Promise.all([
      accept(capture.id, { proposalIds: ids(capture) }, key),
      accept(capture.id, { proposalIds: ids(capture) }, key),
    ]);
    expect(both.map((res) => res.statusCode)).toEqual([201, 201]);
    expect(await productsNamed('Invented doubled')).toHaveLength(1);
  });

  it('adds nothing when one of them is bad', async () => {
    const capture = await ready([
      { name: 'Invented good' },
      // Not an attribute of the category: the catalog refuses it.
      { name: 'Invented bad', categoryId: 'lighting', attributes: { voltage: 12 } },
    ]);
    const res = await accept(capture.id, { proposalIds: ids(capture) });
    expect(res.statusCode).toBe(400);
    expect(await productsNamed('Invented good')).toEqual([]);
    const after = await get<Capture>(w, w.home, `/captures/${capture.id}`);
    expect(after.proposals.map((proposal) => proposal.status)).toEqual(['ready', 'ready']);
    expect(after.accepts).toEqual([]);
  });

  it('refuses an unanswered question, and takes the answer', async () => {
    const capture = await ready([
      {
        name: 'Invented bulb',
        quantity: 2,
        question: { text: 'Which bulbs are these?', options: [{ id: 'e26', label: 'E26 bulbs', values: { name: 'Invented E26 bulb' } }] },
      },
      { name: 'Invented candle' },
    ]);
    const [bulb, candle] = ids(capture);
    expect(capture.proposals[0]).toMatchObject({ status: 'needs_answer', question: { options: [{ id: 'e26' }] } });

    const refused = await accept(capture.id, { proposalIds: [bulb, candle] });
    expect([refused.statusCode, codeOf(refused)]).toEqual([409, 'PROPOSAL_STATE']);
    expect(await named('Invented candle')).toEqual([]);

    // Correcting a value does not answer the question.
    const corrected = await call(w, w.home, 'PATCH', `/proposals/${bulb}`, { quantity: 4 });
    expect(data<Capture>(corrected).proposals[0]!.status).toBe('needs_answer');
    const wrong = await call(w, w.home, 'PATCH', `/proposals/${bulb}`, { answer: { optionId: 'nope' } });
    expect([wrong.statusCode, codeOf(wrong)]).toEqual([400, 'CAPTURE_UNKNOWN_ANSWER']);
    const answered = await call(w, w.home, 'PATCH', `/proposals/${bulb}`, { answer: { optionId: 'e26' } });
    expect(data<Capture>(answered).proposals[0]).toMatchObject({ status: 'ready', name: 'Invented E26 bulb', question: null });
    await ok(accept(capture.id, { proposalIds: [bulb] }));
    expect(await named('Invented E26 bulb')).toMatchObject([{ totalQuantity: 4 }]);
  });

  it('keeps rejected and unanswered ones out of the inventory', async () => {
    const capture = await ready([
      { name: 'Invented rejected' },
      { name: 'Invented unanswered', question: { text: 'What is it?', options: [] } },
    ]);
    const rejected = await call(w, w.home, 'POST', `/proposals/${ids(capture)[0]}/reject`);
    expect(rejected.statusCode).toBe(200);
    expect(data<Capture>(rejected).status).toBe('ready');
    expect([...(await productsNamed('Invented rejected')), ...(await productsNamed('Invented unanswered'))]).toEqual([]);
    const again = await call(w, w.home, 'PATCH', `/proposals/${ids(capture)[0]}`, { name: 'Back' });
    expect([again.statusCode, codeOf(again)]).toEqual([409, 'PROPOSAL_STATE']);
  });

  it('adds to a known product, and puts each row where it says', async () => {
    const known = await made(w, w.home, '/products', { name: 'Invented known sauce' });
    const capture = await ready([{ name: 'Invented sauce jar', quantity: 1 }], null);
    const [id] = ids(capture);
    const chosen = await call(w, w.home, 'PATCH', `/proposals/${id}`, { productId: known.id, placeId: otherShelf });
    expect(data<Capture>(chosen).proposals[0]).toMatchObject({ product: { id: known.id, held: 0 } });
    const done = await ok(accept(capture.id, { proposalIds: [id], placeId: shelf }));
    expect(done.accept.items[0]!.productId).toBe(known.id);
    expect(done.capture.placeId).toBe(shelf);
    expect(await productsNamed('Invented sauce jar')).toEqual([]);
    const product = await get<{ lots: Array<{ placeId: string }> }>(w, w.home, `/products/${known.id}`);
    expect(product.lots.map((lot) => lot.placeId)).toEqual([otherShelf]);
  });

  it('makes tracked things as assets', async () => {
    const capture = await ready([{ name: 'Invented drill', categoryId: 'tools', quantity: 2 }]);
    expect(capture.proposals[0]!.trackAs).toBe('asset');
    const done = await ok(accept(capture.id, { proposalIds: ids(capture) }));
    expect(done.accept.items[0]!.assetIds).toHaveLength(2);
    const product = await get<{ assets: Array<{ placeId: string }>; lots: unknown[] }>(w, w.home, `/products/${done.accept.items[0]!.productId}`);
    expect([product.assets.map((asset) => asset.placeId), product.lots]).toEqual([[shelf, shelf], []]);

    const half = await ready([{ name: 'Invented half drill', categoryId: 'tools', quantity: 1.5 }]);
    const res = await accept(half.id, { proposalIds: ids(half) });
    expect([res.statusCode, codeOf(res)]).toEqual([400, 'CAPTURE_ASSET_QUANTITY']);
  });

  it('is undone as a whole, once, and can be done again', async () => {
    const capture = await ready([
      { name: 'Invented undone stock', quantity: 5 },
      { name: 'Invented undone tool', categoryId: 'tools' },
    ]);
    const done = await ok(accept(capture.id, { proposalIds: ids(capture) }));
    const undo = () => call(w, w.home, 'POST', `/captures/${capture.id}/accepts/${done.accept.id}/undo`);
    const first = await undo();
    expect(first.statusCode).toBe(200);
    const after = data<Capture>(first);
    expect(after.proposals.map((proposal) => [proposal.status, proposal.accepted])).toEqual([
      ['ready', null],
      ['ready', null],
    ]);
    expect(after).toMatchObject({ status: 'ready', accepts: [{ id: done.accept.id, undoneAt: expect.any(String) }] });
    expect([...(await named('Invented undone stock')), ...(await named('Invented undone tool'))]).toEqual([]);
    expect((await undo()).statusCode).toBe(200);
    await ok(accept(capture.id, { proposalIds: ids(capture) }));
    expect(await named('Invented undone stock')).toMatchObject([{ totalQuantity: 5 }]);
  });

  it('is not undone once something it made has moved on', async () => {
    const capture = await ready([{ name: 'Invented moved tool', categoryId: 'tools' }]);
    const done = await ok(accept(capture.id, { proposalIds: ids(capture) }));
    const moved = await w.app.inject({
      method: 'POST',
      url: '/api/movements/move',
      headers: { authorization: `Bearer ${w.home}`, 'idempotency-key': randomUUID() },
      payload: { assetId: done.accept.items[0]!.assetIds[0], toPlaceId: otherShelf },
    });
    expect(moved.statusCode).toBe(201);
    const res = await call(w, w.home, 'POST', `/captures/${capture.id}/accepts/${done.accept.id}/undo`);
    expect([res.statusCode, codeOf(res)]).toEqual([409, 'UNDO_NOT_POSSIBLE']);
  });
});

describe('another household, and a viewer', () => {
  it('see and change nothing', async () => {
    const capture = await ready([{ name: 'Invented private' }]);
    const [id] = ids(capture);
    const done = await ok(accept(capture.id, { proposalIds: [id] }));
    const theirs: Array<['GET' | 'POST' | 'PATCH', string, object?]> = [
      ['GET', `/captures/${capture.id}`],
      ['PATCH', `/captures/${capture.id}`, { placeId: null }],
      ['POST', `/captures/${capture.id}/retry`],
      ['POST', `/captures/${capture.id}/accepts/${done.accept.id}/undo`],
      ['PATCH', `/proposals/${id}`, { name: 'Taken' }],
      ['POST', `/proposals/${id}/reject`],
      ['POST', '/captures', { evidenceIds: [photo.id] }],
    ];
    for (const [method, url, payload] of theirs) {
      const res = await call(w, w.other, method, url, payload);
      expect([method, url, res.statusCode]).toEqual([method, url, 404]);
    }
    expect((await accept(capture.id, { proposalIds: [id] }, randomUUID(), w.other)).statusCode).toBe(404);
    expect((await get<{ total: number }>(w, w.other, '/captures')).total).toBe(0);
    expect((await call(w, w.viewer, 'GET', '/captures')).statusCode).toBe(403);
    expect((await call(w, w.viewer, 'POST', '/captures', { evidenceIds: [photo.id] })).statusCode).toBe(403);
    expect(await named('Invented private')).toMatchObject([{ totalQuantity: 1 }]);
  });

  it('cannot be made to point at records of another household', async () => {
    const foreign = await made(w, w.other, '/products', { name: 'Invented foreign' });
    const capture = await ready([{ name: 'Invented pointer' }]);
    const res = await call(w, w.home, 'PATCH', `/proposals/${ids(capture)[0]}`, { productId: foreign.id });
    expect(res.statusCode).toBe(404);
  });
});

describe('a photo that is not there', () => {
  it('is what a new capture says is missing, whether unknown or another household’s', async () => {
    const theirs = await keep(w, w.households.other, await picture(640, 480));
    for (const id of [randomUUID(), theirs.id]) {
      const res = await call(w, w.home, 'POST', '/captures', { evidenceIds: [id] });
      expect([res.statusCode, res.json().message]).toEqual([404, 'Photo not found']);
    }
  });
});
