// Proposed changes on PostgreSQL: both or neither, stale, twice, by someone
// else, expired and undo. The proposals come from a conversation with the fake
// model, so they are what the screen gets. Every record is invented.
import { AiConfigService, AiService } from '@marinoscar/platform-api/ai';
import { randomUUID } from 'node:crypto';

import { call, get, made, system, world } from '../evidence/harness';
import { data } from '../places/households';
import { calls, says, scripted } from './script';

const w = world();
const ai = scripted();
let garage: string;
let attic: string;

type Proposal = {
  id: string;
  status: string;
  movementIds: string[];
  updatedAt: string;
  changes: Array<{ summary: string; before?: { quantity: number }; after?: { quantity: number; moved?: number }; problem?: string }>;
};

beforeAll(async () => {
  const house = (await made(w, w.home, '/properties', { name: 'Hillside house', kind: 'home' })).id;
  garage = (await made(w, w.home, '/places', { propertyId: house, name: 'Garage', kind: 'room' })).id;
  attic = (await made(w, w.home, '/places', { propertyId: house, name: 'Attic', kind: 'room' })).id;
  const service = w.app.get(AiService, { strict: false });
  jest.spyOn(w.app.get(AiConfigService, { strict: false }), 'assertEnabled').mockResolvedValue();
  jest.spyOn(service, 'forUser').mockImplementation((userId, scope) => {
    ai.harness.addUserKey(userId, 'sk-invented', ['fake-model']);
    ai.harness.setDefaultModel(userId, { provider: 'openai', modelId: 'fake-model' });
    return ai.harness.ai.forUser(userId, { orgId: scope!.orgId });
  });
});

const stock = async (quantity = 4) =>
  made<{ productId: string; lotId: string }>(w, w.home, '/inventory/items', { kind: 'stock', name: 'Invented bulb', quantity, placeId: garage });
const lots = async (productId: string) =>
  (await get<{ lots: Array<{ quantity: number; placeId: string }> }>(w, w.home, `/products/${productId}`)).lots
    .filter((lot) => lot.quantity > 0)
    .map((lot) => [lot.placeId === attic ? 'attic' : 'garage', lot.quantity])
    .sort();
const write = (url: string, payload: object, token = w.home) =>
  w.app.inject({
    method: 'POST',
    url: `/api${url}`,
    headers: { authorization: `Bearer ${token}`, 'idempotency-key': randomUUID() },
    payload,
  });
/** Confirms the revision on the screen: the one given, else the one there now. */
const confirm = async (id: string, token = w.home, updatedAt?: string) =>
  call(w, token, 'POST', `/proposed-changes/${id}/confirm`, { updatedAt: updatedAt ?? (await get<Proposal>(w, w.home, `/proposed-changes/${id}`)).updatedAt });

async function propose(...changes: object[]): Promise<Proposal> {
  ai.play(calls(['propose_changes', { changes }]), says('Confirm these changes.'));
  const conversation = randomUUID();
  const res = await call(w, w.home, 'POST', `/conversations/${conversation}/messages`, { text: 'I used two and moved the rest' });
  const frame = res.payload.split('\n\n').find((block) => block.startsWith('event: proposal'))!;
  const proposal = JSON.parse(frame.split('\ndata: ')[1]!) as Proposal;
  const kept = await get<{ messages: Array<{ proposals: Proposal[] }> }>(w, w.home, `/conversations/${conversation}`);
  expect(kept.messages[1]!.proposals.map((each) => each.id)).toEqual([proposal.id]);
  return proposal;
}
const twoThenRest = (lotId: string) => [
  { kind: 'use', lotId, quantity: 2 },
  { kind: 'move', lotId, toPlaceId: attic },
];

it('shows two changes that build on each other, and makes both once', async () => {
  const { productId, lotId } = await stock();
  const proposal = await propose(...twoThenRest(lotId));
  expect(proposal.changes.map((change) => [change.before?.quantity, change.after?.quantity, change.after?.moved, change.problem])).toEqual([
    [4, 2, undefined, undefined],
    [2, 0, 2, undefined],
  ]);
  expect(await lots(productId)).toEqual([['garage', 4]]);

  const [first, second] = await Promise.all([confirm(proposal.id), confirm(proposal.id)]);
  expect([first.statusCode, second.statusCode]).toEqual([200, 200]);
  const done = data<Proposal>(await confirm(proposal.id));
  expect([done.status, done.movementIds.length]).toEqual(['confirmed', 2]);
  expect(await lots(productId)).toEqual([['attic', 2]]);

  // Undo, last first, with the movements' own Undo.
  for (const id of [...done.movementIds].reverse()) expect((await write(`/movements/${id}/undo`, {})).statusCode).toBeLessThan(300);
  expect(await lots(productId)).toEqual([['garage', 4]]);
});

it('writes nothing when one of the two cannot be made', async () => {
  const { productId, lotId } = await stock();
  const proposal = await propose({ kind: 'use', lotId, quantity: 3 }, { kind: 'move', lotId, quantity: 3, toPlaceId: attic });
  expect(proposal.changes[1]!.problem).toBe('NOT_ENOUGH_STOCK');
  expect((await confirm(proposal.id)).statusCode).toBe(409);
  expect(await lots(productId)).toEqual([['garage', 4]]);
});

it('works it out again when stock changed, and waits for another confirmation', async () => {
  const { productId, lotId } = await stock();
  const proposal = await propose(...twoThenRest(lotId));
  await write('/movements/use', { lotId, quantity: 1 });
  const stale = await confirm(proposal.id);
  expect([stale.statusCode, stale.json().code]).toEqual([409, 'PROPOSAL_STALE']);
  expect(stale.json().details.proposal.changes[0].before.quantity).toBe(3);
  expect(await lots(productId)).toEqual([['garage', 3]]);
  expect((await confirm(proposal.id)).statusCode).toBe(200);
  expect(await lots(productId)).toEqual([['attic', 1]]);
});

it('is confirmed only by the person who asked', async () => {
  const { lotId } = await stock();
  const { id } = await propose(...twoThenRest(lotId));
  expect((await confirm(id, w.viewer)).statusCode).toBe(403);
  expect((await confirm(id, w.other)).statusCode).toBe(404);
  // Another member of the household who may change the inventory.
  const viewer = await get<{ id: string }>(w, w.viewer, '/auth/me');
  await system(w).runAsSystem('migration-tooling', (tx) => tx.proposedChange.update({ where: { id }, data: { userId: viewer.id } }));
  expect((await confirm(id, w.home, new Date().toISOString())).statusCode).toBe(404);
});

it('expires after a day, and can be dismissed', async () => {
  const { productId, lotId } = await stock();
  const old = await propose(...twoThenRest(lotId));
  await system(w).runAsSystem('migration-tooling', (tx) => tx.proposedChange.update({ where: { id: old.id }, data: { expiresAt: new Date(0) } }));
  expect((await confirm(old.id)).json().code).toBe('PROPOSAL_EXPIRED');
  expect((await get<Proposal>(w, w.home, `/proposed-changes/${old.id}`)).status).toBe('expired');

  const dropped = await propose(...twoThenRest(lotId));
  expect(data<Proposal>(await call(w, w.home, 'POST', `/proposed-changes/${dropped.id}/dismiss`)).status).toBe('dismissed');
  expect((await confirm(dropped.id)).json().code).toBe('PROPOSAL_CLOSED');
  expect(await lots(productId)).toEqual([['garage', 4]]);
});

it('takes an edited quantity and place, and an edited new item', async () => {
  const { productId, lotId } = await stock();
  const { id } = await propose({ kind: 'use', lotId, quantity: 2 });
  const edited = await call(w, w.home, 'PATCH', `/proposed-changes/${id}`, { edits: [{ index: 0, quantity: 1 }] });
  expect(data<Proposal>(edited).changes[0]!.after!.quantity).toBe(3);
  const tooMany = await call(w, w.home, 'PATCH', `/proposed-changes/${id}`, { edits: [{ index: 0, quantity: 9 }] });
  expect(tooMany.json().code).toBe('PROPOSAL_INVALID');
  await confirm(id);
  expect(await lots(productId)).toEqual([['garage', 3]]);

  ai.play(calls(['propose_item', { kind: 'stock', name: 'Invented tape', quantity: 2, placeId: garage }]), says('Confirm this.'));
  const res = await call(w, w.home, 'POST', `/conversations/${randomUUID()}/messages`, { text: 'Add two rolls of tape' });
  const item = JSON.parse(res.payload.split('event: proposal\ndata: ')[1]!.split('\n\n')[0]!) as Proposal;
  await call(w, w.home, 'PATCH', `/proposed-changes/${item.id}`, {
    edits: [{ index: 0, item: { kind: 'stock', name: 'Invented cloth tape', quantity: 5, placeId: attic } }],
  });
  const done = data<Proposal>(await confirm(item.id));
  expect([done.status, done.movementIds.length]).toEqual(['confirmed', 1]);
  const found = await get<{ items: Array<{ name: string }> }>(w, w.home, '/search?q=cloth tape');
  expect(found.items.map((each) => each.name)).toEqual(['Invented cloth tape']);
});

it('confirms only the revision the person saw', async () => {
  const { productId, lotId } = await stock();
  const seen = await propose({ kind: 'use', lotId, quantity: 1 });
  await call(w, w.home, 'PATCH', `/proposed-changes/${seen.id}`, { edits: [{ index: 0, quantity: 4 }] });
  const old = await confirm(seen.id, w.home, seen.updatedAt);
  expect([old.statusCode, old.json().code]).toEqual([409, 'PROPOSAL_STALE']);
  expect(old.json().details.proposal.changes[0].after.quantity).toBe(0);
  expect((await call(w, w.home, 'POST', `/proposed-changes/${seen.id}/confirm`)).statusCode).toBe(400);
  expect(await lots(productId)).toEqual([['garage', 4]]);
  expect((await confirm(seen.id, w.home, old.json().details.proposal.updatedAt)).statusCode).toBe(200);
});

it('shows what a record holds now when it changed under an edit of it', async () => {
  const { productId } = await stock();
  ai.play(calls(['propose_edit', { productId, changes: { name: 'Invented lamp' } }]), says('Confirm this.'));
  const res = await call(w, w.home, 'POST', `/conversations/${randomUUID()}/messages`, { text: 'Call it a lamp' });
  const proposal = JSON.parse(res.payload.split('event: proposal\ndata: ')[1]!.split('\n\n')[0]!) as Proposal;
  const record = await get<{ updatedAt: string }>(w, w.home, `/products/${productId}`);
  await call(w, w.home, 'PATCH', `/products/${productId}`, { name: 'Invented globe', updatedAt: record.updatedAt });
  const stale = await confirm(proposal.id);
  expect([stale.statusCode, stale.json().code]).toEqual([409, 'PROPOSAL_STALE']);
  expect(stale.json().details.proposal.changes[0].before).toEqual({ name: 'Invented globe' });
});
