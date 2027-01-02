// Answering "bought before" (#122) on real PostgreSQL. Every record is invented.
import { randomUUID } from 'node:crypto';

import { captureViewSchema, type NewProposal } from '../../src/domain/capture/capture.schemas';
import { CaptureResults } from '../../src/domain/capture/capture.results';
import { CaptureIdentifyHandler } from '../../src/domain/capture/identify.job';
import { call, get, keep, made, picture, place, property, world, type Evidence } from '../evidence/harness';
import { data } from '../places/households';
import { hold } from './hold';

const w = world();

let identify: jest.SpyInstance;
let photo: Evidence;
let shelf: string;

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
  photos: Array<{ id: string }>;
  proposals: Array<{ id: string; status: string; boughtBefore: { move: number; add: number; waiting: number } | null }>;
  accepts: Array<{ id: string; action: string | null; quantity: number | null }>;
}

beforeAll(async () => {
  identify = hold(CaptureIdentifyHandler);
  photo = await keep(w, w.home, await picture(800, 600));
  const home = await property(w);
  shelf = await place(w, home);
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

const post = (url: string, payload: object) =>
  w.app.inject({ method: 'POST', url: `/api${url}`, headers: { authorization: `Bearer ${w.home}`, 'idempotency-key': randomUUID() }, payload });
const held = async (name: string) =>
  (await get<{ items: Array<{ name: string; totalQuantity: number; unplacedQuantity: number }> }>(w, w.home, '/inventory?pageSize=100')).items.find(
    (item) => item.name === name,
  );

describe('bought before', () => {
  it('asks before adding, moves what waits, adds what is beyond it, and undoes both', async () => {
    const bought = await call(w, w.home, 'POST', '/purchases', {
      seller: 'Northgate Hardware',
      purchasedOn: '2026-12-12',
      lines: [{ item: { kind: 'stock', name: 'Invented bulb', quantity: 8, brand: 'Lumenor', model: 'LB-26' } }],
    });
    expect(bought.statusCode).toBe(201);
    const capture = await ready([{ name: 'Invented bulb', quantity: 10, brand: 'Lumenor', model: 'LB-26' }]);
    const proposal = capture.proposals[0]!;
    expect(proposal.boughtBefore).toMatchObject({ waiting: 8, move: 8, add: 2 });
    captureViewSchema.parse(capture);

    const plain = await post(`/captures/${capture.id}/accept`, { proposalIds: [proposal.id] });
    expect([plain.statusCode, (plain.json() as { code: string }).code]).toEqual([409, 'BOUGHT_BEFORE']);

    const res = await post(`/proposals/${proposal.id}/bought-before`, { answer: 'here', quantity: 8 });
    expect([res.statusCode, res.statusCode === 200 ? '' : res.body]).toEqual([200, '']);
    const after = data<Capture>(res);
    expect(after.accepts).toMatchObject([{ action: 'bought_here', quantity: 8 }]);
    expect(await held('Invented bulb')).toMatchObject({ totalQuantity: 10, unplacedQuantity: 0 });

    const undone = await post(`/captures/${capture.id}/accepts/${after.accepts[0]!.id}/undo`, {});
    expect(undone.statusCode).toBe(200);
    expect(await held('Invented bulb')).toMatchObject({ totalQuantity: 8, unplacedQuantity: 8 });
    // "No, these are more" adds all of it.
    expect((await post(`/proposals/${proposal.id}/bought-before`, { answer: 'more', quantity: 10 })).statusCode).toBe(200);
    expect(await held('Invented bulb')).toMatchObject({ totalQuantity: 18, unplacedQuantity: 8 });
  });
});
