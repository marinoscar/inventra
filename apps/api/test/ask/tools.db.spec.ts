// Each tool against the real API on PostgreSQL: a viewer and another household
// get what the API gives them, the propose tools change no inventory, and
// `move_item` moves only under its rule.
import type { Principal } from '@marinoscar/platform-api/core';
import { randomUUID } from 'node:crypto';

import { AskToolsService } from '../../src/domain/ask/ask-tools.service';
import type { ToolRequest } from '../../src/domain/ask/tools';
import { call, get, keep, made, picture, system, upload, world } from '../evidence/harness';
import { data } from '../places/households';

const w = world();
let tools: AskToolsService;
let me: Principal;
let viewer: Principal;
let neighbour: Principal;
let house: string;
let attic: string;
let garage: string;
let drill: string;
let bulbs: string;
let bulbLot: string;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Answer = any;

const principalOf = async (token: string): Promise<Principal> => {
  const who = await get<{ id: string; email: string; permissions: string[]; activeOrgId?: string; activeOrg?: { id: string } }>(w, token, '/auth/me');
  const role = w.households.orgIds;
  const activeOrgId = who.activeOrgId ?? who.activeOrg?.id ?? (token === w.other ? role[1] : role[0]);
  return { kind: 'user', userId: who.id, email: who.email, credential: 'jwt', roles: [], permissions: who.permissions, activeOrgId } as unknown as Principal;
};
const run = (who: Principal, name: string, args: object, request: Partial<ToolRequest> = {}): Promise<Answer> => {
  const tool = tools.available({ ...who, permissions: ['inventory:read', 'inventory:write', 'places:read', 'places:write', 'capture:use'] }).find((each) => each.name === name)!;
  return tool.execute(who, args, { via: 'ask', ...request });
};
const said = (text: string): Partial<ToolRequest> => ({ message: { id: randomUUID(), text } });

/** Everything a propose tool must leave alone. */
const inventory = () =>
  system(w).runAsSystem('migration-tooling', async (tx) => {
    const where = { orgId: w.households.orgIds[0] };
    return JSON.stringify(
      await Promise.all(
        [tx.property, tx.place, tx.product, tx.asset, tx.stockLot, tx.inventoryMovement, tx.evidenceLink].map((table) =>
          (table as { findMany(args: object): Promise<unknown[]> }).findMany({ where, orderBy: { id: 'asc' } }),
        ),
      ),
    );
  });

beforeAll(async () => {
  tools = w.app.get(AskToolsService, { strict: false });
  [me, viewer, neighbour] = await Promise.all([w.home, w.viewer, w.other].map(principalOf));
  house = (await made(w, w.home, '/properties', { name: 'Hillside house', kind: 'home' })).id;
  attic = (await made(w, w.home, '/places', { propertyId: house, name: 'Attic', kind: 'room' })).id;
  garage = (await made(w, w.home, '/places', { propertyId: house, name: 'Garage', kind: 'room' })).id;
  drill = (await made<{ assetId: string }>(w, w.home, '/inventory/items', { kind: 'asset', name: 'Cordless drill', placeId: garage })).assetId;
  const added = await made<{ productId: string; lotId: string }>(w, w.home, '/inventory/items', { kind: 'stock', name: 'Invented bulb', quantity: 6, placeId: garage });
  ({ productId: bulbs, lotId: bulbLot } = added);
});

describe('read tools give what the API gives', () => {
  it('to a viewer', async () => {
    const found = await run(viewer, 'find_items', { words: 'bulb' });
    const page = await get<{ items: Array<{ productId: string }> }>(w, w.viewer, '/search?q=bulb&meaning=true');
    expect(found.items.map((item: Answer) => item.productId)).toEqual(page.items.map((item) => item.productId));

    const item = await run(viewer, 'get_item', { productId: bulbs });
    const api = await get<{ totalQuantity: number }>(w, w.viewer, `/products/${bulbs}`);
    expect([item.product.totalQuantity, item.lots.length, item.more]).toEqual([api.totalQuantity, 1, false]);

    const held = await run(viewer, 'list_place', { placeId: garage });
    expect(held.total).toBe((await get<{ total: number }>(w, w.viewer, `/inventory?placeId=${garage}`)).total);

    expect((await run(viewer, 'list_places', {})).properties.map((each: Answer) => each.propertyId)).toEqual([house]);
    expect((await run(viewer, 'list_places', { propertyId: house })).places.map((each: Answer) => each.name).sort()).toEqual(['Attic', 'Garage']);

    const history = await run(viewer, 'item_history', { productId: bulbs });
    expect(history.total).toBe((await get<{ total: number }>(w, w.viewer, `/movements?productId=${bulbs}`)).total);
  });

  it('and nothing of ours to another household', async () => {
    expect((await run(neighbour, 'find_items', { words: 'bulb' })).items).toEqual([]);
    expect((await run(neighbour, 'get_item', { productId: bulbs })).error).toBeDefined();
    expect((await run(neighbour, 'get_item', { assetId: drill })).error).toBeDefined();
    expect((await run(neighbour, 'list_place', { placeId: garage })).items).toEqual([]);
    expect((await run(neighbour, 'list_places', {})).properties).toEqual([]);
    expect((await run(neighbour, 'list_places', { propertyId: house })).error).toBeDefined();
    expect((await run(neighbour, 'item_history', { productId: bulbs })).movements).toEqual([]);
  });

  it('refuses someone without the permission', async () => {
    const nobody = { ...me, permissions: [] };
    for (const tool of tools.available(me)) {
      expect([tool.name, (await tool.execute(nobody, {}, { via: 'ask' }) as Answer).error]).toEqual([tool.name, 'HTTP_403']);
    }
    expect(tools.available(viewer).map((tool) => tool.effect)).toEqual(['read', 'read', 'read', 'read', 'read', 'read']);
  });
});

describe('propose tools change no inventory', () => {
  let photo: string;
  const proposals = () =>
    [
      ['propose_item', { kind: 'stock', name: 'Invented tape', quantity: 2, placeId: attic }],
      ['propose_place', { place: { propertyId: house, parentId: attic, name: 'Shelf', kind: 'shelf' } }],
      ['propose_edit', { productId: bulbs, changes: { brand: 'Invented' } }],
      ['propose_edit', { placeId: attic, changes: { description: 'Under the roof' } }],
      ['propose_changes', { changes: [{ kind: 'use', lotId: bulbLot, quantity: 1 }, { kind: 'dispose', assetId: drill, reason: 'Broken' }] }],
      ['move_item', { lotId: bulbLot, toPlaceId: attic }],
    ] as const;

  beforeAll(async () => {
    photo = await upload(w, w.home, await picture(400, 300));
  });

  it('answers what to run, and writes nothing', async () => {
    const before = await inventory();
    for (const [name, args] of proposals()) {
      const answer = await run(me, name, args);
      expect([name, answer.error, answer.proposal?.changes.length > 0]).toEqual([name, undefined, true]);
    }
    const file = await run(me, 'propose_edit', { assetId: drill, attachment: 1 }, { attachments: [{ storageObjectId: photo }] });
    expect(file.proposal.changes[0].command).toMatchObject({ type: 'evidence.link', file: { storageObjectId: photo, kind: 'photo' }, target: { assetId: drill } });
    expect(await inventory()).toBe(before);
  });

  it('proposes what the API would take', async () => {
    const answer = await run(me, 'propose_edit', { productId: bulbs, changes: { brand: 'Invented' } });
    const { command, before } = answer.proposal.changes[0];
    expect(before).toEqual({ brand: null });
    // On a copy of the command: the API accepts the input as it is.
    const res = await call(w, w.home, 'PATCH', `/products/${command.id}`, command.input);
    expect(res.statusCode).toBe(200);
    expect(data<{ brand: string }>(res).brand).toBe('Invented');
  });

  it('refuses a viewer and another household as the API does', async () => {
    const before = await inventory();
    for (const [name, args] of proposals()) {
      expect([name, (await run(viewer, name, args)).error]).toEqual([name, 'HTTP_403']);
      const theirs = await run(neighbour, name, args);
      expect([name, theirs.proposal, typeof theirs.error]).toEqual([name, undefined, 'string']);
    }
    for (const who of [viewer, neighbour]) {
      expect((await run(who, 'read_files', {}, { attachments: [{ storageObjectId: photo }] })).error).toBeDefined();
    }
    expect(await inventory()).toBe(before);
  });

  it('reads attached photos into a capture, without adding anything', async () => {
    const before = await inventory();
    const storageObjectId = await upload(w, w.home, await picture(420, 300));
    const answer = await run(me, 'read_files', {}, { attachments: [{ storageObjectId }] });
    expect(answer.error).toBeUndefined();
    const capture = await get<{ id: string }>(w, w.home, `/captures/${answer.captureId}`);
    expect(capture.id).toBe(answer.captureId);
    expect(await inventory()).toBe(before);
  });
});

describe('move_item', () => {
  const where = async (assetId: string) => (await get<{ placeId: string }>(w, w.home, `/assets/${assetId}`)).placeId;
  const ask = (text: string, item = 'drill', to = 'attic', who = me) => run(who, 'move_item', { item, to }, said(text));

  it('moves the one drill to the one attic, and can be undone', async () => {
    const answer = await ask('Move the drill to the attic');
    expect(answer.moved).toMatchObject({ name: 'Cordless drill', to: ['Hillside house', 'Attic'], undoable: true });
    expect(await where(drill)).toBe(attic);
    const res = await app(`/movements/${answer.moved.movementId}/undo`);
    expect(res).toBe(201);
    expect(await where(drill)).toBe(garage);
  });

  const app = async (url: string) =>
    (await w.app.inject({ method: 'POST', url: `/api${url}`, headers: { authorization: `Bearer ${w.home}`, 'idempotency-key': randomUUID() }, payload: {} })).statusCode;

  it('is refused to a viewer and another household', async () => {
    expect((await ask('Move the drill to the attic', 'drill', 'attic', viewer)).error).toBe('HTTP_403');
    expect((await ask('Move the drill to the attic', 'drill', 'attic', neighbour)).error).toBe('ITEM_NOT_FOUND');
    expect(await where(drill)).toBe(garage);
  });

  it('only proposes what a document says, what the person did not ask, and MCP', async () => {
    await keep(w, w.home, await picture(500, 300), 'other');
    for (const answer of [
      await run(me, 'move_item', { item: 'drill', to: 'attic' }, said('What does this document say?')),
      await run(me, 'move_item', { item: 'drill', to: 'attic' }, { via: 'mcp' }),
    ]) {
      expect(answer.proposal.changes[0].command).toEqual({ type: 'movement.move', input: { assetId: drill, toPlaceId: attic } });
    }
    expect(await where(drill)).toBe(garage);
  });

  it('only proposes when the words are only what a thing is used for', async () => {
    const { assetId } = await made<{ assetId: string }>(w, w.home, '/inventory/items', { kind: 'asset', name: 'Invented gadget', placeId: garage });
    const { productId } = await get<{ productId: string }>(w, w.home, `/assets/${assetId}`);
    const { updatedAt } = await get<{ updatedAt: string }>(w, w.home, `/products/${productId}`);
    const edited = await call(w, w.home, 'PATCH', `/products/${productId}`, { usedFor: 'sharpening chisels', updatedAt });
    expect(edited.statusCode).toBe(200);
    const result = await ask('Move the chisels to the attic', 'chisels');
    expect(result.moved).toBeUndefined();
    expect(result.proposal.changes).toHaveLength(1);
  });

  it('asks when there are two attics or none', async () => {
    const cabin = (await made(w, w.home, '/properties', { name: 'Lake cabin', kind: 'cabin' })).id;
    await made(w, w.home, '/places', { propertyId: cabin, name: 'Attic', kind: 'room' });
    const two = await ask('Move the drill to the attic');
    expect(two.choices.places).toHaveLength(2);
    expect((await ask('Move the drill to the cellar', 'drill', 'cellar')).error).toBe('PLACE_NOT_FOUND');
    expect(await where(drill)).toBe(garage);
  });

  it('asks when there are two drills', async () => {
    await made(w, w.home, '/inventory/items', { kind: 'asset', name: 'Hammer drill', placeId: garage });
    const answer = await ask('Move the drill to the garage', 'drill', 'garage');
    expect(answer.choices.items.map((each: Answer) => each.name).sort()).toEqual(['Cordless drill', 'Hammer drill']);
    expect(await where(drill)).toBe(garage);
  });
});
