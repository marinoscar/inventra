// "Already here" on real PostgreSQL, as an ordinary role, with two households:
// the same photos sent twice, someone else adding meanwhile, what a person can
// do with it and take back, and taking back an add by hand. The identification
// job is replaced and proposals are handed to `CaptureResults`, as it does.
// Every record is invented.
import { randomUUID } from 'node:crypto';

import { acceptViewSchema, captureViewSchema, toReviewViewSchema, type NewProposal } from '../../src/domain/capture/capture.schemas';
import { CaptureResults } from '../../src/domain/capture/capture.results';
import { CaptureIdentifyHandler } from '../../src/domain/capture/identify.job';
import { call, get, keep, made, picture, property, world, type Evidence } from '../evidence/harness';
import { data } from '../places/households';
import { hold } from './hold';

const w = world();

let identify: jest.SpyInstance;
let photo: Evidence;
let propertyId: string;

interface Proposal {
  id: string;
  status: string;
  name: string;
  quantity: number;
  productId: string | null;
  alreadyHere: { productId: string; productName: string; held: number; counted: boolean; seen: number; toAdd: number; blocked: string | null } | null;
  heldElsewhere: number;
  question: unknown;
}
interface Capture {
  id: string;
  status: string;
  photos: Array<{ id: string }>;
  groups: Array<{ id: string }>;
  proposals: Proposal[];
  accepts: Array<{ id: string; action: string | null; quantity: number | null; proposalIds: string[]; undoneAt: string | null }>;
}
interface Added {
  productId: string;
  lotId: string | null;
  assetId: string | null;
  movementId: string | null;
  createdProduct: boolean;
}

beforeAll(async () => {
  identify = hold(CaptureIdentifyHandler);
  photo = await keep(w, w.home, await picture(800, 600));
  propertyId = await property(w);
});
afterAll(() => identify.mockRestore());

/** A new place, so that one test's things are not here for another. */
const room = async (parentId: string | null = null) =>
  (await made(w, w.home, '/places', { propertyId, parentId, name: `Garage ${randomUUID().slice(0, 8)}`, kind: 'room' })).id;
/** A name no other test uses, and a barcode-free brand and model that make it a `match`. */
const thing = (label: string): NewProposal & { brand: string; model: string } => ({
  name: `Invented ${label} ${randomUUID().slice(0, 6)}`,
  brand: 'Invented Co',
  model: randomUUID().slice(0, 12),
});

const read = async (id: string) => {
  const view = await get<Capture>(w, w.home, `/captures/${id}`);
  captureViewSchema.parse(view);
  return view;
};

/** A capture of a place with these proposals, ready for review. */
async function ready(placeId: string | null, found: NewProposal[], evidenceIds = [photo.id]): Promise<Capture> {
  const capture = await made<Capture>(w, w.home, '/captures', { evidenceIds, placeId });
  const results = w.app.get(CaptureResults, { strict: false });
  const photoId = capture.photos[0]!.id;
  const [first, ...others] = capture.groups;
  expect(await results.ready(w.households.orgIds[0], capture.id, found.map((each) => ({ photoId, ...each })), {}, null, first!.id)).toBeTruthy();
  for (const group of others) await results.ready(w.households.orgIds[0], capture.id, [], {}, null, group.id);
  return read(capture.id);
}

const byHand = async (body: object) => made<Added>(w, w.home, '/inventory/items', body);
const stockOf = (item: NewProposal, placeId: string, quantity: number) =>
  byHand({ kind: 'stock', name: item.name, brand: item.brand, model: item.model, placeId, quantity });

const post = (url: string, payload: object, key: string | null, token = w.home) =>
  w.app.inject({
    method: 'POST',
    url: `/api${url}`,
    headers: { authorization: `Bearer ${token}`, ...(key ? { 'idempotency-key': key } : {}) },
    payload,
  });
const accept = (capture: Capture, proposalIds = capture.proposals.map((each) => each.id), key: string = randomUUID(), placeId?: string) =>
  post(`/captures/${capture.id}/accept`, { proposalIds, ...(placeId ? { placeId } : {}) }, key);
/** As the screen presses it: with the number it was shown, unless one is given. */
const act = (proposal: Proposal, action: string, key: string | null = randomUUID(), token = w.home, shown?: number) => {
  const quantity = action === 'set_count' ? (shown ?? proposal.alreadyHere!.seen) : action === 'add_more' ? (shown ?? proposal.alreadyHere!.toAdd) : undefined;
  return post(`/proposals/${proposal.id}/already-here`, { action, ...(quantity === undefined ? {} : { quantity }) }, key, token);
};
const did = async (res: ReturnType<typeof act>): Promise<Capture> => {
  const done = await res;
  expect([done.statusCode, done.statusCode === 200 ? '' : done.body]).toEqual([200, '']);
  const view = data<Capture>(done);
  captureViewSchema.parse(view);
  return view;
};
const added = async (res: ReturnType<typeof accept>) => {
  const done = await res;
  expect([done.statusCode, done.statusCode === 201 ? '' : done.body]).toEqual([201, '']);
  acceptViewSchema.parse(data(done));
  return data<{ accept: { id: string }; capture: Capture }>(done);
};
const refusal = (res: { statusCode: number; json: () => unknown }) => {
  const body = res.json() as { code?: string; details?: { proposalId?: string } };
  return [res.statusCode, body.code, body.details?.proposalId];
};
const undo = async (capture: Capture, action: string | null) => {
  const taken = [...capture.accepts].reverse().find((each) => each.action === action && !each.undoneAt)!;
  const res = await call(w, w.home, 'POST', `/captures/${capture.id}/accepts/${taken.id}/undo`);
  expect([res.statusCode, res.statusCode === 200 ? '' : res.body]).toEqual([200, '']);
  return data<Capture>(res);
};

interface Product {
  totalQuantity: number;
  archivedAt: string | null;
  lots: Array<{ quantity: number; placeId: string | null }>;
  assets: Array<{ archivedAt: string | null }>;
}
const product = (id: string) => get<Product>(w, w.home, `/products/${id}`);
const linked = async (productId: string) => {
  const res = await get<{ links: Array<{ productId: string | null }> }>(w, w.home, `/evidence/${photo.id}`);
  return res.links.filter((link) => link.productId === productId).length;
};

describe('a capture of a place', () => {
  it('lists what is recorded there or inside it, and says what is elsewhere', async () => {
    const [garage, kitchen] = [await room(), await room()];
    const workbench = await room(garage);
    const [here, inside, away] = [thing('vise'), thing('plane'), thing('jug')];
    await stockOf(here, garage, 3);
    await stockOf(inside, workbench, 1);
    await stockOf(away, kitchen, 10);
    const capture = await ready(garage, [{ ...here, quantity: 8 }, inside, away]);
    expect(capture.proposals.map((each) => [each.alreadyHere && [each.alreadyHere.held, each.alreadyHere.seen], each.heldElsewhere])).toEqual([
      [[3, 8], 0],
      [[1, 1], 0],
      [null, 10],
    ]);
    // A capture with no place compares nothing.
    const anywhere = await ready(null, [here]);
    expect(anywhere.proposals[0]).toMatchObject({ alreadyHere: null, heldElsewhere: 0 });
  });

  it('adds nothing when the same 40 photos are sent a second time', async () => {
    const garage = await room();
    const photos: string[] = [];
    for (let index = 0; index < 40; index += 1) photos.push((await keep(w, w.home, await picture(120 + index, 90))).id);
    // Only names: what the photos themselves prove is what makes them the same things.
    const seen = Array.from({ length: 40 }, (_, index) => ({ name: `Invented jar number ${index + 1}` }));
    const first = await made<Capture>(w, w.home, '/captures', { evidenceIds: photos, placeId: garage });
    const second = await made<Capture>(w, w.home, '/captures', { evidenceIds: photos, placeId: garage });
    const results = w.app.get(CaptureResults, { strict: false });
    for (const capture of [first, second]) {
      for (const [index, group] of capture.groups.entries()) {
        const found = capture.photos.slice(index * 5, index * 5 + 5).map((each, at) => ({ ...seen[index * 5 + at]!, photoId: each.id }));
        await results.ready(w.households.orgIds[0], capture.id, found, {}, null, group.id);
      }
    }
    // Both were identified before anything was added.
    const [one, two] = [await read(first.id), await read(second.id)];
    await added(accept(one));

    // Refused although the screen has not been read again.
    const stale = await accept(two);
    expect(refusal(stale).slice(0, 2)).toEqual([409, 'ALREADY_HERE']);
    const again = await read(second.id);
    expect(again.proposals.filter((each) => each.alreadyHere)).toHaveLength(40);
    expect((await accept(again)).statusCode).toBe(409);
    const items = await get<{ total: number }>(w, w.home, `/inventory?placeId=${garage}&pageSize=1`);
    expect(items.total).toBe(40);

    const review = await get<{ items: Array<{ id: string; counts: Record<string, number> }> }>(w, w.home, `/captures/to-review?placeId=${garage}`);
    toReviewViewSchema.parse(review);
    expect(review.items).toMatchObject([{ id: second.id, counts: { total: 40, open: 40, ready: 0, alreadyHere: 40 } }]);
  });

  it('counts them in To review before the capture is ever opened', async () => {
    const garage = await room();
    const drill = thing('drill');
    const capture = await ready(garage, [drill, thing('saw')]);
    await stockOf(drill, garage, 1);
    const review = await get<{ items: Array<{ counts: Record<string, number> }> }>(w, w.home, `/captures/to-review?placeId=${garage}`);
    expect(review.items).toMatchObject([{ id: capture.id, counts: { open: 2, ready: 1, alreadyHere: 1 } }]);
  });

  it('refuses the whole press when someone else adds it meanwhile', async () => {
    const garage = await room();
    const [drill, saw] = [thing('drill'), thing('saw')];
    const capture = await ready(garage, [drill, saw]);
    const theirs = await stockOf(drill, garage, 1);
    const res = await accept(capture);
    expect(refusal(res)).toEqual([409, 'ALREADY_HERE', capture.proposals[0]!.id]);
    expect((await get<{ total: number }>(w, w.home, `/inventory?placeId=${garage}`)).total).toBe(1);
    expect((await read(capture.id)).proposals[0]!.alreadyHere).toMatchObject({ productId: theirs.productId, held: 1 });
    // The other one is still added.
    await added(accept(capture, [capture.proposals[1]!.id]));
  });

  it('refuses a known product added here since, and a place given only when accepting', async () => {
    const [garage, attic] = [await room(), await room()];
    const drill = thing('drill');
    const known = await stockOf(drill, attic, 2);
    const capture = await ready(garage, [drill]);
    expect(capture.proposals[0]).toMatchObject({ alreadyHere: null, heldElsewhere: 2 });
    expect(refusal(await accept(capture, undefined, randomUUID(), attic)).slice(0, 2)).toEqual([409, 'ALREADY_HERE']);
    expect((await product(known.productId)).totalQuantity).toBe(2);
  });

  it('adds once when two people add the same photos at the same moment', async () => {
    const garage = await room();
    const drill = thing('drill');
    const captures = [await ready(garage, [drill]), await ready(garage, [drill])];
    const both = await Promise.all(captures.map((capture) => accept(capture)));
    expect(both.map((res) => res.statusCode).sort()).toEqual([201, 409]);
    expect((await get<{ total: number }>(w, w.home, `/inventory?placeId=${garage}`)).total).toBe(1);
  });
});

describe('what a person does with it', () => {
  /** Three in the place and inside it, eight in the photos. */
  async function counted() {
    const garage = await room();
    const shelf = await room(garage);
    const jar = thing('screws');
    const first = await stockOf(jar, garage, 2);
    await byHand({ kind: 'stock', productId: first.productId, placeId: shelf, quantity: 1 });
    const capture = await ready(garage, [{ ...jar, quantity: 8 }]);
    return { garage, shelf, capture, proposal: capture.proposals[0]!, productId: first.productId };
  }

  it('keeps the new photos and adds no stock, once, and undo brings it back', async () => {
    const { proposal, productId } = await counted();
    const key = randomUUID();
    const view = await did(act(proposal, 'keep_photos', key));
    expect(view).toMatchObject({ status: 'done', proposals: [{ status: 'accepted', alreadyHere: null }] });
    expect(view.accepts).toMatchObject([{ action: 'keep_photos', proposalIds: [proposal.id] }]);
    expect([(await product(productId)).totalQuantity, await linked(productId)]).toEqual([3, 1]);

    expect((await did(act(proposal, 'keep_photos', key))).accepts).toHaveLength(1);
    expect(refusal(await act(proposal, 'leave', key)).slice(0, 2)).toEqual([409, 'IDEMPOTENCY_KEY_REUSED']);
    expect(refusal(await act(proposal, 'keep_photos')).slice(0, 2)).toEqual([409, 'PROPOSAL_STATE']);
    expect(refusal(await act(proposal, 'keep_photos', null)).slice(0, 2)).toEqual([400, 'IDEMPOTENCY_KEY_REQUIRED']);

    const back = await undo(view, 'keep_photos');
    expect(back).toMatchObject({ status: 'ready', proposals: [{ status: 'ready', alreadyHere: { held: 3 } }] });
    expect(await linked(productId)).toBe(0);
  });

  it('leaves it, keeping no photo, and undo brings it and its question back', async () => {
    const garage = await room();
    const jar = thing('nails');
    const { productId } = await stockOf(jar, garage, 2);
    const capture = await ready(garage, [{ ...jar, question: { text: 'Two or three?', options: [] } }]);
    const view = await did(act(capture.proposals[0]!, 'leave'));
    expect(view).toMatchObject({ status: 'done', proposals: [{ status: 'rejected' }], accepts: [{ action: 'leave' }] });
    expect(await linked(productId)).toBe(0);
    expect((await undo(view, 'leave')).proposals[0]).toMatchObject({ status: 'needs_answer', question: { text: 'Two or three?' } });
  });

  it('is a normal row once it is another one, which undo takes back', async () => {
    const { capture, proposal, productId } = await counted();
    const view = await did(act(proposal, 'another'));
    expect(view.proposals[0]).toMatchObject({ status: 'ready', alreadyHere: null, productId });
    expect(refusal(await act(proposal, 'another')).slice(0, 2)).toEqual([409, 'NOT_ALREADY_HERE']);
    expect((await undo(view, 'another')).proposals[0]!.alreadyHere).toMatchObject({ held: 3 });

    await did(act(proposal, 'another'));
    await added(accept(capture));
    expect((await product(productId)).totalQuantity).toBe(11);
  });

  it('sets the count of the place and inside it, both ways, and undo restores each lot', async () => {
    const { garage, shelf, proposal, productId } = await counted();
    const lots = async () =>
      (await product(productId)).lots.map((lot) => [lot.placeId === garage ? 'garage' : 'shelf', lot.quantity]).sort();
    const key = randomUUID();
    const view = await did(act(proposal, 'set_count', key));
    await did(act(proposal, 'set_count', key));
    expect(view.proposals[0]).toMatchObject({ status: 'accepted' });
    expect(await lots()).toEqual([['garage', 7], ['shelf', 1]]);
    expect(await linked(productId)).toBe(1);
    const history = await get<{ items: Array<{ kind: string; via: string }> }>(w, w.home, `/movements?productId=${productId}`);
    expect(history.items.filter((each) => each.kind === 'adjust')).toMatchObject([{ via: 'capture' }]);

    await undo(view, 'set_count');
    expect(await lots()).toEqual([['garage', 2], ['shelf', 1]]);

    const fewer = await call(w, w.home, 'PATCH', `/proposals/${proposal.id}`, { quantity: 1 });
    expect(fewer.statusCode).toBe(200);
    // The old number is still on the screen.
    expect(refusal(await act(proposal, 'set_count')).slice(0, 2)).toEqual([409, 'ALREADY_HERE_CHANGED']);
    const down = await did(act(data<Capture>(fewer).proposals[0]!, 'set_count'));
    expect((await product(productId)).totalQuantity).toBe(1);
    await undo(down, 'set_count');
    expect(await lots()).toEqual([['garage', 2], ['shelf', 1]]);
  });

  it('adds what the photos show on top, once however often it is pressed, and undo removes it', async () => {
    const { proposal, productId } = await counted();
    const key = randomUUID();
    const both = await Promise.all([act(proposal, 'add_more', key), act(proposal, 'add_more', key)]);
    expect(both.map((res) => res.statusCode)).toEqual([200, 200]);
    expect((await product(productId)).totalQuantity).toBe(11);
    await undo(data<Capture>(both[0]!), 'add_more');
    expect((await product(productId)).totalQuantity).toBe(3);
  });

  it('has no count for a thing tracked one by one, and is refused when it is no longer here', async () => {
    const garage = await room();
    const drill = thing('driver');
    const first = await byHand({ kind: 'asset', name: drill.name, brand: drill.brand, model: drill.model, placeId: garage });
    const capture = await ready(garage, [drill]);
    const [proposal] = capture.proposals;
    expect(proposal!.alreadyHere).toMatchObject({ held: 1, counted: false });
    expect(refusal(await act(proposal!, 'set_count')).slice(0, 2)).toEqual([409, 'CAPTURE_NOT_COUNTED']);
    expect((await call(w, w.home, 'POST', `/assets/${first.assetId}/archive`)).statusCode).toBeLessThan(300);
    expect(refusal(await act(proposal!, 'keep_photos')).slice(0, 2)).toEqual([409, 'NOT_ALREADY_HERE']);
  });

  it('is nobody else’s to do', async () => {
    const { proposal, productId } = await counted();
    expect((await act(proposal, 'add_more', randomUUID(), w.other)).statusCode).toBe(404);
    expect((await act(proposal, 'add_more', randomUUID(), w.viewer)).statusCode).toBe(403);
    expect((await product(productId)).totalQuantity).toBe(3);
  });
});

describe('two rows of one held thing', () => {
  async function twoRows() {
    const garage = await room();
    const jar = thing('washers');
    const { productId } = await stockOf(jar, garage, 1);
    const capture = await ready(garage, [{ ...jar, quantity: 2 }, { ...jar, quantity: 3 }]);
    return { garage, capture, productId };
  }

  it('sets one count from both, closes both in one record, and undo brings both back', async () => {
    const { capture, productId } = await twoRows();
    const [first, second] = capture.proposals;
    expect(capture.proposals.map((each) => [each.alreadyHere!.seen, each.alreadyHere!.held])).toEqual([[5, 1], [5, 1]]);
    // The number of one row alone is not what was seen.
    expect(refusal(await act(first!, 'set_count', randomUUID(), w.home, 2)).slice(0, 2)).toEqual([409, 'ALREADY_HERE_CHANGED']);
    const view = await did(act(second!, 'set_count'));
    expect((await product(productId)).totalQuantity).toBe(5);
    expect(view).toMatchObject({ status: 'done', proposals: [{ status: 'accepted' }, { status: 'accepted' }] });
    expect(view.accepts).toMatchObject([{ action: 'set_count', quantity: 5 }]);
    expect(view.accepts[0]!.proposalIds).toHaveLength(2);
    const back = await undo(view, 'set_count');
    expect((await product(productId)).totalQuantity).toBe(1);
    expect(back.proposals.map((each) => each.status)).toEqual(['ready', 'ready']);
  });

  it('adds both, or leaves both, with one press', async () => {
    const { capture, productId } = await twoRows();
    const view = await did(act(capture.proposals[0]!, 'add_more'));
    expect((await product(productId)).totalQuantity).toBe(6);
    expect(view.accepts).toMatchObject([{ action: 'add_more', quantity: 5 }]);
    const back = await undo(view, 'add_more');
    expect((await product(productId)).totalQuantity).toBe(1);
    const left = await did(act(back.proposals[1]!, 'leave'));
    expect(left.proposals.map((each) => each.status)).toEqual(['rejected', 'rejected']);
  });

  it('has no count to set while photos are still looked at', async () => {
    const garage = await room();
    const jar = thing('anchors');
    await stockOf(jar, garage, 1);
    const photos: string[] = [];
    for (let index = 0; index < 6; index += 1) photos.push((await keep(w, w.home, await picture(300 + index, 200))).id);
    const capture = await made<Capture>(w, w.home, '/captures', { evidenceIds: photos, placeId: garage });
    await w.app
      .get(CaptureResults, { strict: false })
      .ready(w.households.orgIds[0], capture.id, [{ ...jar, quantity: 2, photoId: capture.photos[0]!.id }], {}, null, capture.groups[0]!.id);
    const view = await read(capture.id);
    expect(view).toMatchObject({ status: 'processing' });
    expect(view.proposals[0]!.alreadyHere).toMatchObject({ blocked: 'looking' });
    expect(refusal(await act(view.proposals[0]!, 'set_count')).slice(0, 2)).toEqual([409, 'CAPTURE_STILL_LOOKING']);
  });
});

describe('the same photo again, with two things of one name', () => {
  const box = (x: number) => ({ x, y: 0.1, w: 0.3, h: 0.5 });

  async function sentTwice(boxes: boolean) {
    const garage = await room();
    const shot = (await keep(w, w.home, await picture(500 + Math.floor(Math.random() * 400), 300))).id;
    const name = `Invented twin jar ${randomUUID().slice(0, 6)}`;
    const seen = [0.05, 0.6].map((x) => ({ name, ...(boxes ? { box: box(x) } : {}) }));
    // Both identified before anything is added.
    const first = await ready(garage, seen, [shot]);
    const second = await ready(garage, seen, [shot]);
    await added(accept(first));
    return { garage, second };
  }

  it('pairs each row with the one at its spot and adds nothing', async () => {
    const { garage, second } = await sentTwice(true);
    expect((await accept(second)).statusCode).toBe(409);
    const again = await read(second.id);
    expect(again.proposals.map((each) => Boolean(each.alreadyHere))).toEqual([true, true]);
    expect(new Set(again.proposals.map((each) => each.productId)).size).toBe(2);
    expect((await get<{ total: number }>(w, w.home, `/inventory?placeId=${garage}`)).total).toBe(2);
  });

  it('asks which one where the spots cannot tell, and adds nothing', async () => {
    const { garage, second } = await sentTwice(false);
    expect((await accept(second)).statusCode).toBe(409);
    expect((await read(second.id)).proposals.map((each) => each.status)).toEqual(['needs_answer', 'needs_answer']);
    expect((await get<{ total: number }>(w, w.home, `/inventory?placeId=${garage}`)).total).toBe(2);
  });
});

describe('a place given only when accepting a capture with none', () => {
  it('is compared like the capture’s own', async () => {
    const attic = await room();
    const [drill, later] = [thing('drill'), thing('saw')];
    await stockOf(drill, attic, 2);
    const capture = await ready(null, [drill, later]);
    await stockOf(later, attic, 1);
    for (const proposal of capture.proposals) {
      expect(refusal(await accept(capture, [proposal.id], randomUUID(), attic))).toEqual([409, 'ALREADY_HERE', proposal.id]);
    }
    expect((await get<{ total: number }>(w, w.home, `/inventory?placeId=${attic}`)).total).toBe(2);
  });
});

describe('undo of an add by hand', () => {
  const takeBack = (item: Added, token = w.home) => call(w, token, 'POST', '/inventory/items/undo', item);
  const undone = async (item: Added) => {
    const res = await takeBack(item);
    expect([res.statusCode, res.statusCode === 200 ? '' : res.body]).toEqual([200, '']);
    return data<{ productArchived: boolean }>(res);
  };

  it('takes back the stock and the product it created, once', async () => {
    const garage = await room();
    const item = await stockOf(thing('lamp'), garage, 4);
    expect(item).toMatchObject({ createdProduct: true, movementId: expect.any(String) });
    expect(await undone(item)).toEqual({ productArchived: true });
    // The second press answers the same.
    expect(await undone(item)).toEqual({ productArchived: true });
    expect(await product(item.productId)).toMatchObject({ totalQuantity: 0, archivedAt: expect.any(String) });
  });

  it('keeps a product that was there before, or that something else uses now', async () => {
    const garage = await room();
    const first = await stockOf(thing('rope'), garage, 1);
    const more = await byHand({ kind: 'stock', productId: first.productId, placeId: garage, quantity: 5 });
    expect(more.createdProduct).toBe(false);
    expect(await undone(first)).toEqual({ productArchived: false });
    expect((await product(first.productId)).totalQuantity).toBe(5);
    expect(await undone(more)).toEqual({ productArchived: false });
    expect(await product(first.productId)).toMatchObject({ totalQuantity: 0, archivedAt: null });
  });

  it('archives a thing tracked one by one, unless it has moved since', async () => {
    const [garage, attic] = [await room(), await room()];
    const name = thing('ladder').name;
    const item = await byHand({ kind: 'asset', name, placeId: garage });
    expect(item).toMatchObject({ movementId: null, assetId: expect.any(String) });
    expect(await undone(item)).toEqual({ productArchived: true });
    expect((await product(item.productId)).assets).toMatchObject([{ archivedAt: expect.any(String) }]);

    const moved = await byHand({ kind: 'asset', name: thing('ladder').name, placeId: garage });
    expect((await post('/movements/move', { assetId: moved.assetId, toPlaceId: attic }, randomUUID())).statusCode).toBe(201);
    expect(refusal(await takeBack(moved)).slice(0, 2)).toEqual([409, 'UNDO_NOT_POSSIBLE']);
  });

  it('takes back only the receive of that product, no other movement of the history', async () => {
    const garage = await room();
    const first = await stockOf(thing('glue'), garage, 4);
    const other = await stockOf(thing('tape'), garage, 2);
    const used = await post('/movements/use', { lotId: first.lotId, quantity: 1 }, randomUUID());
    expect(used.statusCode).toBe(201);
    const usedId = data<{ movement: { id: string } }>(used).movement.id;
    for (const movementId of [usedId, other.movementId]) {
      expect(refusal(await takeBack({ ...first, movementId })).slice(0, 2)).toEqual([409, 'UNDO_NOT_POSSIBLE']);
    }
    expect([(await product(first.productId)).totalQuantity, (await product(other.productId)).totalQuantity]).toEqual([3, 2]);
  });

  it('is refused for another household, a viewer, and an asset of another product', async () => {
    const garage = await room();
    const item = await byHand({ kind: 'asset', name: thing('pump').name, placeId: garage });
    const other = await byHand({ kind: 'asset', name: thing('hose').name, placeId: garage });
    expect((await takeBack(item, w.other)).statusCode).toBe(404);
    expect((await takeBack(item, w.viewer)).statusCode).toBe(403);
    expect((await takeBack({ ...item, assetId: other.assetId })).statusCode).toBe(409);
    expect((await product(item.productId)).assets).toMatchObject([{ archivedAt: null }]);
  });
});
