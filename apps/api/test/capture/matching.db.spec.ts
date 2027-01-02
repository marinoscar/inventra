// Matching on real PostgreSQL, as an ordinary role, with two households. The
// identification job is replaced and proposals are handed to `CaptureResults`,
// as it does. Every record is invented.
import { randomUUID } from 'node:crypto';

import { captureViewSchema, type Match, type NewProposal, type Question } from '../../src/domain/capture/capture.schemas';
import { CaptureResults } from '../../src/domain/capture/capture.results';
import { CaptureIdentifyHandler } from '../../src/domain/capture/identify.job';
import { call, get, keep, made, picture, system, world, type Evidence } from '../evidence/harness';
import { data } from '../places/households';

const w = world();

let identify: jest.SpyInstance;
let photo: Evidence;
let otherPhoto: Evidence;

interface Proposal {
  id: string;
  status: string;
  productId: string | null;
  product: { id: string; held: number } | null;
  match: Match | null;
  question: Question | null;
}
interface Capture {
  id: string;
  proposals: Proposal[];
}

beforeAll(async () => {
  identify = jest.spyOn(CaptureIdentifyHandler.prototype, 'process').mockResolvedValue();
  photo = await keep(w, w.home, await picture(800, 600));
  otherPhoto = await keep(w, w.other, await picture(800, 600));
});

afterAll(() => identify.mockRestore());

const product = (token: string, body: object) => made<{ id: string }>(w, token, '/products', body);

async function ready(found: NewProposal[], token = w.home, household = 0): Promise<Capture> {
  const capture = await made<Capture>(w, token, '/captures', { evidenceIds: [token === w.home ? photo.id : otherPhoto.id] });
  expect(await w.app.get(CaptureResults, { strict: false }).ready(w.households.orgIds[household]!, capture.id, found)).toBe(true);
  const view = await get<Capture>(w, token, `/captures/${capture.id}`);
  captureViewSchema.parse(view);
  return view;
}

const one = async (found: NewProposal) => (await ready([found])).proposals[0]!;

async function patch(proposal: Proposal, body: object, token = w.home): Promise<Proposal> {
  const res = await call(w, token, 'PATCH', `/proposals/${proposal.id}`, body);
  expect([res.statusCode, res.statusCode === 200 ? '' : res.body]).toEqual([200, '']);
  return data<Capture>(res).proposals.find((each) => each.id === proposal.id)!;
}

const rejections = (productId: string) =>
  system(w).runAsSystem('migration-tooling', (tx) => tx.matchRejection.count({ where: { productId } }));

describe('matching a capture', () => {
  it('proposes adding stock for a known barcode, and shows why', async () => {
    const sauce = await product(w.home, { name: 'Invented sauce', codes: [{ kind: 'ean13', code: '4006381333931' }] });
    const proposal = await one({ name: 'A jar', labelText: '4 006381 333931' });
    expect(proposal).toMatchObject({
      status: 'ready',
      productId: sauce.id,
      product: { id: sauce.id },
      match: { outcome: 'match', rule: 'barcode', reason: 'Same barcode' },
    });
  });

  it('never offers another household its products', async () => {
    const theirs = await product(w.other, {
      name: 'Invented kettle',
      brand: 'Invented Co',
      model: 'K-1',
      codes: [{ kind: 'ean13', code: '5012345678900' }],
    });
    const proposal = await one({ name: 'Invented kettle', brand: 'Invented Co', model: 'K-1', labelText: '5012345678900' });
    expect(proposal).toMatchObject({ productId: null, match: { outcome: 'none', candidates: [] } });
    // And they are offered their own.
    const own = await ready([{ name: 'Invented kettle', brand: 'Invented Co', model: 'K1' }], w.other, 1);
    expect(own.proposals[0]).toMatchObject({ productId: theirs.id, match: { outcome: 'match', rule: 'model' } });
  });

  it('asks which of two, and takes the answer', async () => {
    const first = await product(w.home, { name: 'Invented bulb', categoryId: 'lighting', attributes: { base: 'E27' } });
    const second = await product(w.home, { name: 'Invented bulb small', categoryId: 'lighting', attributes: { base: 'E27' } });
    const proposal = await one({ name: 'Invented bulb', categoryId: 'lighting', attributes: { base: 'E27' } });
    expect(proposal).toMatchObject({ status: 'needs_answer', productId: null, match: { outcome: 'likely' } });
    expect(proposal.question!.options.map((option) => option.id).sort()).toEqual([first.id, second.id].sort());

    const answered = await patch(proposal, { answer: { optionId: second.id } });
    expect(answered).toMatchObject({ status: 'ready', productId: second.id, question: null });
    // The person's choice stands when the thing is matched again.
    const renamed = await patch(answered, { name: 'Invented lamp bulb' });
    expect(renamed).toMatchObject({ status: 'ready', productId: second.id, question: null });
  });

  it('remembers "Something else" for the pair', async () => {
    const first = await product(w.home, { name: 'Invented hose', categoryId: 'general' });
    const second = await product(w.home, { name: 'Invented hose long', categoryId: 'general' });
    // Two of one model: a question.
    await call(w, w.home, 'PATCH', `/products/${first.id}`, {
      updatedAt: (await get<{ updatedAt: string }>(w, w.home, `/products/${first.id}`)).updatedAt,
      brand: 'Invented Co',
      model: 'H-2',
    });
    await call(w, w.home, 'PATCH', `/products/${second.id}`, {
      updatedAt: (await get<{ updatedAt: string }>(w, w.home, `/products/${second.id}`)).updatedAt,
      brand: 'Invented Co',
      model: 'H-2',
    });
    const seen = { name: 'Invented hose', brand: 'Invented Co', model: 'H-2' };
    const proposal = await one(seen);
    expect(proposal.status).toBe('needs_answer');
    const other = await patch(proposal, { answer: { other: true } });
    expect(other).toMatchObject({ status: 'ready', productId: null, question: null, match: { outcome: 'none' } });
    expect([await rejections(first.id), await rejections(second.id)]).toEqual([1, 1]);
    // The next time the same thing is seen, neither is offered.
    expect(await one(seen)).toMatchObject({ status: 'ready', productId: null, match: { outcome: 'none' } });
  });

  it('remembers "It is different", and matches again when the values change', async () => {
    const saw = await product(w.home, { name: 'Invented saw', brand: 'Invented Co', model: 'S-9' });
    const proposal = await one({ name: 'A tool' });
    expect(proposal.match).toMatchObject({ outcome: 'none' });
    const named = await patch(proposal, { brand: 'Invented Co', model: 's9' });
    expect(named).toMatchObject({ productId: saw.id, match: { outcome: 'match' } });
    const taken = await patch(named, { model: 'other' });
    expect(taken).toMatchObject({ productId: null, match: { outcome: 'none' } });

    const again = await patch(taken, { model: 'S-9' });
    expect(again.productId).toBe(saw.id);
    const different = await patch(again, { productId: null });
    expect(different).toMatchObject({ productId: null, match: { outcome: 'none', candidates: [] } });
    expect(await patch(different, { name: 'Invented saw' })).toMatchObject({ productId: null, match: { outcome: 'none' } });
    expect(await rejections(saw.id)).toBeGreaterThan(0);
  });

  it('asks after what identification asked is answered, and withdraws when nothing is left to ask', async () => {
    await product(w.home, { name: 'Invented tape', brand: 'Invented Co', model: 'T-1' });
    await product(w.home, { name: 'Invented tape wide', brand: 'Invented Co', model: 'T-1' });
    const count = { text: 'How many are there?', options: [{ id: 'count0', label: '2', values: { quantity: 2 } }] };
    const proposal = await one({ name: 'Invented tape', brand: 'Invented Co', model: 'T-1', question: count });
    expect(proposal.question!.text).toBe(count.text);
    const answered = await patch(proposal, { answer: { optionId: 'count0' } });
    expect(answered).toMatchObject({ status: 'needs_answer', question: { text: 'Which kind is it?' } });
    expect(await patch(answered, { model: 'T-100' })).toMatchObject({ status: 'ready', question: null });
  });

  it('adds stock to the matched product when accepted, and ignores an archived one', async () => {
    const soap = await product(w.home, { name: 'Invented soap', brand: 'Invented Co', model: randomUUID().slice(0, 8) });
    const model = (await get<{ model: string }>(w, w.home, `/products/${soap.id}`)).model;
    const capture = await ready([{ name: 'Soap', brand: 'Invented Co', model, quantity: 3 }]);
    const res = await w.app.inject({
      method: 'POST',
      url: `/api/captures/${capture.id}/accept`,
      headers: { authorization: `Bearer ${w.home}`, 'idempotency-key': randomUUID() },
      payload: { proposalIds: [capture.proposals[0]!.id] },
    });
    expect([res.statusCode, res.statusCode === 201 ? '' : res.body]).toEqual([201, '']);
    expect((await get<{ totalQuantity: number }>(w, w.home, `/products/${soap.id}`)).totalQuantity).toBe(3);

    expect((await call(w, w.home, 'POST', `/products/${soap.id}/archive?keepStock=true`)).statusCode).toBeLessThan(300);
    expect(await one({ name: 'Soap', brand: 'Invented Co', model })).toMatchObject({ productId: null, match: { outcome: 'none' } });
  });
});
