// Receipts on real PostgreSQL with two households. The reading job is held and
// what it would have read is handed to `CaptureResults`. Every record is invented.
import { randomUUID } from 'node:crypto';
import { PDFDocument } from 'pdf-lib';

import { CaptureResults } from '../../src/domain/capture/capture.results';
import { CaptureInvoiceHandler } from '../../src/domain/capture/invoice.job';
import { ItemLookupService } from '../../src/domain/capture/lookup.service';
import { readPart, type PartPlan } from '../../src/domain/capture/invoice.map';
import type { InvoiceLine, InvoiceResult } from '../../src/domain/capture/invoice.schema';
import { call, get, keep, made, picture, place, property, system, until, world, type Evidence } from '../evidence/harness';
import { data } from '../places/households';
import { hold } from './hold';

const w = world();
let held: jest.SpyInstance;
let shelf: string;

beforeAll(async () => {
  held = hold(CaptureInvoiceHandler);
  shelf = await place(w, await property(w));
});
afterAll(() => held.mockRestore());

interface Capture {
  id: string;
  purpose: string;
  status: string;
  placeId: string | null;
  proposals: Array<{ id: string; status: string; name: string; productId: string | null; line: { amount: number }; web: null | { status: string; reason: string | null } }>;
  accepts: Array<{ id: string; undoneAt: string | null }>;
  invoice: { seller: string | null; recorded: { purchaseId: string } | null; purchaseId: string | null; owned: Record<string, unknown> };
}

const line = (name: string, changes: Partial<InvoiceLine> = {}): InvoiceLine => ({
  kind: 'item', textOnDocument: name.toUpperCase(), name, description: null, brand: null, model: null, category: null,
  attributes: [], extraDetails: [], quantity: null, packCount: null, packSize: null, counting: 'each', unit: null,
  amount: 10, unitPrice: null, warrantyUntil: null, page: 1, box: null, likely: [], ...changes,
});
const read = (orderNumber: string, lines: InvoiceLine[]): InvoiceResult => ({
  seller: 'Northgate Hardware', orderNumber, invoiceNumber: null, purchasedOn: '2026-12-12', currency: 'USD',
  total: lines.length * 10, returnBy: null, sources: [{ field: 'seller', page: 1, box: { x: 0, y: 0, w: 0.5, h: 0.1 } }], lines,
});

const pdf = async (w_: typeof w) => {
  const document = await PDFDocument.create();
  document.addPage().drawText(`invented ${randomUUID()}`);
  return keep(w_, w_.home, Buffer.from(await document.save()), 'other', 'application/pdf');
};
const start = async (file: Evidence, extra: object = {}) => made<Capture>(w, w.home, '/captures', { evidenceIds: [file.id], ...extra });

/** A capture of this document with what was read of it. */
async function ready(file: Evidence, result: InvoiceResult, extra: object = {}): Promise<Capture> {
  const capture = await start(file, extra);
  const groups = await system(w).runAsSystem('migration-tooling', (tx) => tx.captureGroup.findMany({ where: { sessionId: capture.id } }));
  const found = readPart(result, groups[0]!.part as unknown as PartPlan);
  await w.app.get(CaptureResults, { strict: false }).readyLines(w.households.orgIds[0], capture.id, groups[0]!.id, found.result, found.lines, {});
  return get<Capture>(w, w.home, `/captures/${capture.id}`);
}
const accept = (capture: Capture, payload: object = {}, key = randomUUID(), token = w.home) =>
  w.app.inject({
    method: 'POST',
    url: `/api/captures/${capture.id}/accept-invoice`,
    headers: { authorization: `Bearer ${token}`, 'idempotency-key': key },
    payload: { proposalIds: capture.proposals.map((proposal) => proposal.id), ...payload },
  });
const code = (res: { json: () => unknown }) => (res.json() as { code: string }).code;
const count = async (name: string) =>
  (await system(w).runAsSystem('migration-tooling', (tx) => tx.product.count({ where: { name, orgId: w.households.orgIds[0], archivedAt: null } })));

it('has no place by default, even after one was used, and adds nothing until accepted', async () => {
  await start(await keep(w, w.home, await picture(400, 300)), { placeId: shelf });
  const capture = await ready(await pdf(w), read('A-1', [line('Invented clamp')]), { placeId: shelf });
  expect(capture).toMatchObject({ purpose: 'invoice', status: 'ready', placeId: null });
  expect(await count('Invented clamp')).toBe(0);
  const fromPlace = await start(await pdf(w), { placeId: shelf, placeFromHere: true });
  expect(fromPlace.placeId).toBe(shelf);
});

it('records the items and the purchase once, however often it is sent, and undoes both', async () => {
  const capture = await ready(await pdf(w), read('A-2', [line('Invented level', { quantity: 2, textOnDocument: 'LEVEL QTY 2' })]));
  const key = randomUUID();
  const first = await accept(capture, {}, key);
  expect([first.statusCode, first.statusCode === 201 ? '' : first.body]).toEqual([201, '']);
  expect((await accept(capture, {}, key)).statusCode).toBe(201);
  expect(await count('Invented level')).toBe(1);
  const after = data<{ accept: { id: string }; capture: Capture }>(first);
  const purchase = await get<{ lines: Array<{ quantity: number; unitPrice: number; lotId: string }>; documents: unknown[]; facts: Array<{ field: string; source: string }> }>(
    w, w.home, `/purchases/${after.capture.invoice.purchaseId}`,
  );
  expect(purchase.lines).toEqual([expect.objectContaining({ quantity: 2, unitPrice: 5, lotId: expect.any(String) })]);
  expect(purchase.documents.length).toBeGreaterThan(0);
  expect(purchase.facts).toContainEqual({ field: 'seller', source: 'read' });

  const undone = await call(w, w.home, 'POST', `/captures/${capture.id}/accepts/${after.accept.id}/undo`);
  expect(undone.statusCode).toBeLessThan(300);
  expect(await system(w).runAsSystem('migration-tooling', (tx) => tx.purchase.count({ where: { orderNumber: 'A-2' } }))).toBe(0);
});

it('does not add the same order shared twice', async () => {
  await accept(await ready(await pdf(w), read('A-3', [line('Invented trowel')])));
  const again = await ready(await pdf(w), read('A-3', [line('Invented trowel')]));
  expect(again.invoice.recorded).toMatchObject({ purchaseId: expect.any(String) });
  const res = await accept(again);
  expect([res.statusCode, code(res)]).toEqual([409, 'PURCHASE_EXISTS']);
  const into = await accept(again, { purchaseId: again.invoice.recorded!.purchaseId });
  expect([into.statusCode, code(into)]).toEqual([409, 'CAPTURE_LINE_RECORDED']);
  expect(await count('Invented trowel')).toBe(1);
});

it('adds the purchase to a thing already recorded, after asking', async () => {
  const drill = (await made(w, w.home, '/products', { name: 'Invented cordless drill', categoryId: 'tools' })).id;
  await made(w, w.home, '/assets', { productId: drill });
  const capture = await ready(await pdf(w), read('A-4', [line('Invented cordless drill', { category: 'tools' })]));
    expect(capture.invoice.owned[drill]).toBeDefined();
  expect(code(await accept(capture))).toBe('CAPTURE_SAME_UNANSWERED');
  await call(w, w.home, 'PATCH', `/proposals/${capture.proposals[0]!.id}/line`, { same: true });
  expect((await accept(capture)).statusCode).toBe(201);
  const assets = await system(w).runAsSystem('migration-tooling', (tx) => tx.asset.findMany({ where: { productId: drill }, include: { purchaseLines: true } }));
  expect(assets).toHaveLength(1);
  expect(assets[0]!.purchaseLines).toHaveLength(1);
});

it('is the household own: another gets 404', async () => {
  const capture = await ready(await pdf(w), read('A-5', [line('Invented rasp')]));
  expect((await accept(capture, {}, randomUUID(), w.other)).statusCode).toBe(404);
  expect((await call(w, w.other, 'PATCH', `/captures/${capture.id}/invoice`, { seller: 'x' })).statusCode).toBe(404);
});

describe('each goods line is looked up on the web', () => {
  const inputs = async (capture: Capture) => {
    const ids = await system(w).runAsSystem('migration-tooling', (tx) => tx.proposal.findMany({ where: { sessionId: capture.id, lookupId: { not: null } }, select: { lookupId: true } }));
    return system(w).runAsSystem('migration-tooling', (tx) => tx.itemLookup.findMany({ where: { id: { in: ids.map((each) => each.lookupId!) } } }));
  };
  const goods = () => read(`L-${randomUUID().slice(0, 8)}`, [line('Invented mallet'), line('Invented fitting visit', { kind: 'service' })]);

  it('sends the printed line and the shop, and nothing for a service', async () => {
    const capture = await ready(await pdf(w), goods());
    const sent = await inputs(capture);
    expect(sent.map((each) => each.input)).toEqual([expect.objectContaining({ name: 'Invented mallet', line: 'INVENTED MALLET', shop: 'Northgate Hardware' })]);
    expect(JSON.stringify(sent[0]!.input)).not.toMatch(/L-|10/);
  });

  it('looks nothing up when the person, or the household, switched it off', async () => {
    expect(await inputs(await ready(await pdf(w), goods(), { lookUp: false }))).toEqual([]);
    const off = jest.spyOn(w.app.get(ItemLookupService, { strict: false }), 'automatic').mockResolvedValue(false);
    expect(await inputs(await ready(await pdf(w), goods()))).toEqual([]);
    off.mockRestore();
  });

  it('is still added as the document says when the lookup fails', async () => {
    // No AI key in this household, so the lookup job fails.
    const first = await ready(await pdf(w), read('L-F', [line('Invented bench vise')]));
    const capture = await until(
      () => get<Capture>(w, w.home, `/captures/${first.id}`),
      (found) => found.proposals.every((each) => each.web?.status !== 'waiting'),
    );
    expect(capture.proposals[0]!.web).toMatchObject({ status: 'failed' });
    expect((await accept(capture)).statusCode).toBe(201);
    expect(await count('Invented bench vise')).toBe(1);
  });
});

it('reads photos as a document when the first look says so, and as things again when asked', async () => {
  const photo = await keep(w, w.home, await picture(500, 400));
  const { id } = await made<Capture>(w, w.home, '/captures', { evidenceIds: [photo.id] });
  expect(await w.app.get(CaptureResults, { strict: false }).readAsDocument(w.households.orgIds[0], id)).toBe(true);
  expect((await get<Capture>(w, w.home, `/captures/${id}`)).purpose).toBe('invoice');
  await system(w).runAsSystem('migration-tooling', (tx) => tx.captureSession.update({ where: { id }, data: { status: 'failed' } }));
  const back = await call(w, w.home, 'PATCH', `/captures/${id}`, { purpose: 'items' });
  expect([back.statusCode, back.statusCode === 200 ? '' : back.body]).toEqual([200, '']);
});

it('leaves what a receipt adds without a place waiting to be put away, under its shop', async () => {
  const capture = await ready(await pdf(w), read('A-9', [line('Invented sander')]));
  expect((await accept(capture)).statusCode).toBe(201);
  const waiting = await get<{ items: Array<{ name: string; purchase: { seller: string } | null }> }>(w, w.home, '/movements/put-away?pageSize=100');
  expect(waiting.items).toContainEqual(expect.objectContaining({ name: 'Invented sander', purchase: expect.objectContaining({ seller: 'Northgate Hardware' }) }));
});
