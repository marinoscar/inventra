// A file added to an item (#62) on real PostgreSQL with two households. The job
// is held and what it would have read is written as it writes it. Invented records.
import { randomUUID } from 'node:crypto';

import { CaptureCompleteHandler } from '../../src/domain/capture/completion.job';
import type { CompletionResult } from '../../src/domain/capture/completion.schema';
import { call, get, keep, made, picture, system, world, type Evidence } from '../evidence/harness';
import { data } from '../places/households';
import { hold } from './hold';

const w = world();
let held: jest.SpyInstance;
beforeAll(() => {
  held = hold(CaptureCompleteHandler);
});
afterAll(() => held.mockRestore());

interface View {
  missing: Array<{ key: string }>;
  completion: null | {
    id: string;
    status: string;
    different: { shows: string } | null;
    details: Array<{ keys: string[]; value: string; question: { text: string } | null }>;
  };
}

const result = (changes: Partial<CompletionResult> = {}): CompletionResult => ({ documentKind: 'item', sameThing: true, shows: null, values: [], purchase: null, ...changes });
const value = (field: string, text: string, printed = true) => ({ field, value: text, printed, file: 1, page: 1 });

async function drill() {
  const product = await made<{ id: string }>(w, w.home, '/products', { name: `Invented drill ${randomUUID()}`, categoryId: 'tools', attributes: { voltage: 20 } });
  const asset = await made<{ id: string }>(w, w.home, '/assets', { productId: product.id });
  return { productId: product.id, assetId: asset.id };
}
const add = (productId: string, file: Evidence) => call(w, w.home, 'POST', `/products/${productId}/completion`, { evidenceIds: [file.id] });
const photo = async () => keep(w, w.home, await picture(300, 200));

async function read(productId: string, read_: CompletionResult): Promise<View> {
  expect((await add(productId, await photo())).statusCode).toBe(200);
  await system(w).runAsSystem('migration-tooling', (tx) => tx.itemCompletion.updateMany({ where: { productId, status: 'waiting' }, data: { status: 'done', result: read_ } }));
  return get<View>(w, w.home, `/products/${productId}/completion`);
}
const accept = (id: string, body: object, token = w.home) => call(w, token, 'POST', `/completions/${id}/accept`, body);

it('fills empty fields only when accepted', async () => {
  const { productId, assetId } = await drill();
  const view = await read(productId, result({ values: [value('model', 'HD-18'), value('serialNumber', 'HX-0000-EXAMPLE')] }));
  expect(view.completion!.details.map((each) => each.keys[0])).toEqual(['model', 'serialNumber']);
  expect((await get<{ model: string | null }>(w, w.home, `/products/${productId}`)).model).toBeNull();

  expect((await accept(view.completion!.id, { fields: ['model', 'serialNumber'] })).statusCode).toBe(200);
  const product = await get<{ model: string; facts: Array<{ field: string; source: string; assetId: string | null }> }>(w, w.home, `/products/${productId}`);
  expect(product.model).toBe('HD-18');
  expect(product.facts).toEqual(expect.arrayContaining([expect.objectContaining({ field: 'model', source: 'read' }), expect.objectContaining({ field: 'serialNumber', source: 'read', assetId })]));
});

it('records the purchase of an existing item from an invoice', async () => {
  const { productId, assetId } = await drill();
  const purchase = { seller: 'Northgate Hardware', purchasedOn: '2026-12-12', orderNumber: `NG-${randomUUID().slice(0, 8)}`, invoiceNumber: null, currency: 'USD', total: 129, returnBy: null, unitPrice: 129, warrantyUntil: '2029-12-12', file: 1, page: 1, otherLines: 0 };
  const view = await read(productId, result({ documentKind: 'invoice', purchase }));
  expect(view.missing.map((each) => each.key)).toContain('purchase');
  const fields = view.completion!.details.flatMap((each) => each.keys);
  const after = data<View>(await accept(view.completion!.id, { fields }));
  expect(after.completion).toBeNull();
  expect(after.missing.map((each) => each.key)).not.toContain('purchase');
  const list = await get<{ items: Array<{ seller: string; lines: Array<{ assetId: string; unitPrice: number }> }> }>(w, w.home, `/purchases?assetId=${assetId}`);
  expect(list.items).toMatchObject([{ seller: 'Northgate Hardware', lines: [{ assetId, unitPrice: 129 }] }]);
});

it('asks about a conflict and changes nothing until it is answered', async () => {
  const { productId } = await drill();
  const view = await read(productId, result({ values: [value('attributes.voltage', '18')] }));
  const [detail] = view.completion!.details;
  expect(detail!.question!.text).toBe('You said 20 V. The label says 18 V.');
  const voltage = async () => (await get<{ attributes: { voltage: number } }>(w, w.home, `/products/${productId}`)).attributes.voltage;
  expect(await voltage()).toBe(20);
  const kept = data<View>(await accept(view.completion!.id, { fields: [], keep: ['attributes.voltage'] }));
  expect(kept.completion).toBeNull();
  expect(await voltage()).toBe(20);
});

it('offers nothing of a different thing, and moves it to a capture of its own', async () => {
  const { productId } = await drill();
  const view = await read(productId, result({ sameThing: false, shows: 'a drill bit set', values: [value('model', 'BIT-21')] }));
  expect(view.completion).toMatchObject({ different: { shows: 'a drill bit set' }, details: [] });
  const res = await call(w, w.home, 'POST', `/completions/${view.completion!.id}/separate`, {});
  expect([res.statusCode, data<{ captureId: string }>(res).captureId]).toEqual([200, expect.any(String)]);
  expect((await get<View>(w, w.home, `/products/${productId}/completion`)).completion).toBeNull();
});

it('reads the same file once', async () => {
  const { productId } = await drill();
  const file = await photo();
  await add(productId, file);
  await add(productId, file);
  expect(await system(w).runAsSystem('migration-tooling', (tx) => tx.itemCompletion.count({ where: { productId } }))).toBe(1);
});

it('keeps one household out of another', async () => {
  const { productId } = await drill();
  const view = await read(productId, result({ values: [value('model', 'HD-18')] }));
  expect((await call(w, w.other, 'GET', `/products/${productId}/completion`)).statusCode).toBe(404);
  expect((await accept(view.completion!.id, { fields: ['model'] }, w.other)).statusCode).toBe(404);
  expect((await call(w, w.other, 'POST', `/completions/${view.completion!.id}/close`, {})).statusCode).toBe(404);
  const others = await get<{ items: Array<{ productId: string }> }>(w, w.other, '/completeness');
  expect(others.items.map((each) => each.productId)).not.toContain(productId);
});
