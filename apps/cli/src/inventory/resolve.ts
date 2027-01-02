/** A name, a path or an id to one thing. Two fit: never pick one. */
import { createInterface } from 'node:readline/promises';

import { ApiError, type ApiClient } from '@marinoscar/platform-cli/api-client';

import { allPages, placeName, placeTree, type Asset, type Lot, type Product, type Property, type Row } from './api.js';
import { ambiguous, INVENTORY_EXIT, InventoryError, notFound, refused, type Candidate } from './errors.js';

export interface Ask {
  /** Offer a choice when several fit (a terminal, without --json). */
  interactive: boolean;
}

/** The terminal's choice; a test replaces `question`. */
export const terminal = {
  async question(prompt: string): Promise<string> {
    const line = createInterface({ input: process.stdin, output: process.stderr });
    try {
      return await line.question(prompt);
    } finally {
      line.close();
    }
  },
};

export async function one<T>(what: string, found: T[], describe: (each: T) => Candidate, ask: Ask, missing: string): Promise<T> {
  if (found.length === 0) throw notFound(missing);
  if (found.length === 1) return found[0]!;
  const candidates = found.map(describe);
  if (ask.interactive) {
    process.stderr.write(`More than one fits "${what}":\n${candidates.map((c, i) => `  ${i + 1}. ${c.label}`).join('\n')}\n`);
    const answer = await terminal.question('Which one (number, or Enter to stop)? ');
    const chosen = found[Number(answer.trim()) - 1];
    if (chosen !== undefined) return chosen;
  }
  throw ambiguous(what, candidates);
}

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const segments = (text: string) => text.split('/').map((part) => part.trim()).filter(Boolean);

export interface FoundProperty {
  id: string;
  name: string;
}

export async function resolveProperty(client: ApiClient, text: string, ask: Ask): Promise<FoundProperty> {
  const all = await allPages<Property>(client, '/properties');
  const found = all.filter((each) => (ID.test(text) ? each.id === text.toLowerCase() : same(each.name, text)));
  return one(text, found, (p) => ({ id: p.id, label: p.name }), ask, `No property "${text}".`);
}

export interface FoundPlace {
  id: string;
  /** `Property/Room/Drawer`. */
  path: string;
}

/** A place by id, name, or the end of its path (`Drawer 2`, `Utility room/Drawer 2`). */
export async function resolvePlace(client: ApiClient, text: string, ask: Ask, property?: string): Promise<FoundPlace> {
  const within = property ? await resolveProperty(client, property, ask) : undefined;
  const all = (await placeTree(client))
    .filter((each) => !within || each.property.id === within.id)
    .flatMap((each) => each.places.map((place) => ({ id: place.id, full: [each.property.name, ...place.path] })));
  const wanted = segments(text);
  const found = ID.test(text)
    ? all.filter((each) => each.id === text.toLowerCase())
    : all.filter((each) => wanted.length > 0 && wanted.length <= each.full.length && wanted.every((part, i) => same(part, each.full[each.full.length - wanted.length + i]!)));
  const place = await one(text, found, (p) => ({ id: p.id, label: p.full.join('/') }), ask, `No place "${text}".`);
  return { id: place.id, path: place.full.join('/') };
}

export interface FoundItem {
  productId: string;
  /** Set for one tracked thing; `null` for something counted. */
  assetId: string | null;
  /** Set when the caller named one lot. */
  lotId: string | null;
  name: string;
  /** Set when the caller named it as `Place/Item`. */
  place?: FoundPlace;
}

async function orNone<T>(answer: Promise<T>): Promise<T | undefined> {
  try {
    return await answer;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return undefined;
    throw error;
  }
}

async function itemById(client: ApiClient, id: string): Promise<FoundItem> {
  const product = await orNone(client.get<Product>(`/products/${id}`));
  if (product) return { productId: product.id, assetId: null, lotId: null, name: product.name };
  const asset = await orNone(client.get<Asset>(`/assets/${id}`));
  if (asset) {
    const of = await client.get<Product>(`/products/${asset.productId}`);
    return { productId: of.id, assetId: asset.id, lotId: null, name: asset.name ?? of.name };
  }
  const lot = await orNone(client.get<Lot>(`/lots/${id}`));
  if (lot) {
    const of = await client.get<Product>(`/products/${lot.productId}`);
    return { productId: of.id, assetId: null, lotId: lot.id, name: of.name };
  }
  throw notFound(`Nothing with the id ${id}.`);
}

const rowLabel = (row: Row) => {
  const where = row.places.map((place) => place.path.join('/')).join(', ') || 'no place';
  return `${row.name} (${row.assetId ? 'one thing' : `${row.totalQuantity} ${row.unit}`}, ${where})`;
};

/** The rows a name fits: the ones called exactly that, or else the ones whose name has every word. */
export async function rowsNamed(client: ApiClient, name: string): Promise<{ exact: Row[]; partial: Row[] }> {
  const rows = await allPages<Row>(client, '/inventory', { q: name.slice(0, 200) });
  const words = name.toLowerCase().split(/\s+/).filter(Boolean);
  return {
    exact: rows.filter((row) => same(row.name, name)),
    partial: rows.filter((row) => words.every((word) => row.name.toLowerCase().includes(word))),
  };
}

/**
 * A change never acts on part of a name ("oil" is in "Aluminium foil"): a
 * terminal is offered the close ones, anything else gets them with their ids.
 */
async function meant(text: string, close: Row[], ask: Ask): Promise<Row> {
  const candidates = close.map((row) => ({ id: row.assetId ?? row.productId, label: rowLabel(row) }));
  const list = (lines: string[]) => lines.join('\n');
  if (ask.interactive) {
    process.stderr.write(`Nothing is called exactly "${text}". Close:\n${list(candidates.map((c, i) => `  ${i + 1}. ${c.label}`))}\n`);
    const answer = await terminal.question('Which one (number, or Enter to stop)? ');
    const chosen = close[Number(answer.trim()) - 1];
    if (chosen !== undefined) return chosen;
  }
  throw new InventoryError(
    'NOT_EXACT',
    `Nothing is called exactly "${text}". Use the whole name or an id:\n${list(candidates.map((c) => `  ${c.id}  ${c.label}`))}`,
    INVENTORY_EXIT.UNCLEAR,
    candidates,
  );
}

/** The item a change is about, by id, whole name or path (`Drawer 2/AA batteries`). */
export async function resolveItem(client: ApiClient, text: string, ask: Ask): Promise<FoundItem> {
  if (ID.test(text)) return itemById(client, text.toLowerCase());
  let { exact, partial } = await rowsNamed(client, text);
  let place: FoundPlace | undefined;
  const parts = segments(text);
  if (exact.length === 0 && partial.length === 0 && parts.length > 1) {
    place = await resolvePlace(client, parts.slice(0, -1).join('/'), ask);
    ({ exact, partial } = await rowsNamed(client, parts.at(-1)!));
    const there = (row: Row) => row.places.some((held) => held.id === place!.id);
    [exact, partial] = [exact.filter(there), partial.filter(there)];
  }
  const row =
    exact.length === 0 && partial.length > 0
      ? await meant(text, partial, ask)
      : await one(text, exact, (r) => ({ id: r.assetId ?? r.productId, label: rowLabel(r) }), ask, `Nothing called "${text}".`);
  return { productId: row.productId, assetId: row.assetId, lotId: null, name: row.name, ...(place ? { place } : {}) };
}

/** The one lot of a counted item that a command is about, narrowed by a place. */
export async function resolveLot(client: ApiClient, item: FoundItem, ask: Ask, place?: FoundPlace): Promise<{ lot: Lot; product: Product }> {
  if (item.assetId) throw refused('ONE_THING', `${item.name} is one thing you track: it has no amount.`);
  const product = await client.get<Product>(`/products/${item.productId}`);
  let lots = product.lots;
  if (item.lotId) lots = lots.filter((lot) => lot.id === item.lotId);
  const within = [item.place, place].filter((each) => each !== undefined);
  lots = lots.filter((lot) => within.every((each) => lot.placeId === each.id));
  const held = lots.filter((lot) => lot.quantity > 0);
  const lot = await one(
    item.name,
    held.length ? held : lots,
    (l) => ({ id: l.id, label: `${item.name}: ${l.quantity} ${product.unit} in ${placeName(l.place)}` }),
    ask,
    `No ${item.name} is held${within.length ? ` in ${within.map((each) => each.path).join(' and ')}` : ''}.`,
  );
  return { lot, product };
}
