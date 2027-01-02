/** The parts of the public API's answers the CLI reads. */
import type { ApiClient } from '@marinoscar/platform-cli/api-client';

export interface Page<T> {
  items: T[];
  total: number;
}

export interface HeldAt {
  id: string;
  /** The property's name, then the places down to this one. */
  path: string[];
  quantity: number;
}

/** A row of GET /inventory and GET /search: a product's stock, or one asset. */
export interface Row {
  productId: string;
  assetId: string | null;
  name: string;
  totalQuantity: number;
  unit: string;
  places: HeldAt[];
  unplacedQuantity: number;
}

export interface PlaceRef {
  id: string;
  propertyName: string;
  path: string[];
}

export interface Lot {
  id: string;
  productId: string;
  placeId: string | null;
  quantity: number;
  place: PlaceRef | null;
}

export interface Product {
  id: string;
  name: string;
  unit: string;
  totalQuantity: number;
  lots: Lot[];
  /** In the answer for one product. */
  assets?: { id: string }[];
}

export interface Asset {
  id: string;
  productId: string;
  name: string | null;
  placeId: string | null;
  place: PlaceRef | null;
}

export interface Property {
  id: string;
  name: string;
  kind: string;
}

export interface Place {
  id: string;
  name: string;
  kind: string;
  depth: number;
  /** Names from the top place of its property down to this one. */
  path: string[];
  contents: { lots: number; assets: number };
}

export interface MovementResult {
  movement: { id: string; quantity: number; lines: { toPlace: PlaceRef | null; fromPlace: PlaceRef | null }[] };
  lots: Lot[];
  total: number | null;
}

/** Every row of a paged list. */
export async function allPages<T>(client: ApiClient, path: string, query: Record<string, string> = {}): Promise<T[]> {
  const rows: T[] = [];
  for (let page = 1; ; page += 1) {
    const answer = await client.get<Page<T>>(path, { query: { ...query, page, pageSize: 100 } });
    rows.push(...answer.items);
    if (answer.items.length === 0 || rows.length >= answer.total) return rows;
  }
}

/** Every property with its places, in tree order. */
export async function placeTree(client: ApiClient): Promise<{ property: Property; places: Place[] }[]> {
  const properties = await allPages<Property>(client, '/properties');
  return Promise.all(
    properties.map(async (property) => ({ property, places: inTreeOrder(await client.get<Place[]>(`/properties/${property.id}/places`)) })),
  );
}

/** Each place before what is inside it; the API's order is kept among siblings. */
export function inTreeOrder(places: Place[]): Place[] {
  const key = (path: string[]) => path.join('\u0000');
  const order = new Map(places.map((place, index) => [key(place.path), index]));
  const ranks = (place: Place) => place.path.map((_, depth) => order.get(key(place.path.slice(0, depth + 1))) ?? 0);
  return [...places].sort((a, b) => {
    const [left, right] = [ranks(a), ranks(b)];
    for (let i = 0; i < Math.min(left.length, right.length); i += 1) {
      if (left[i] !== right[i]) return left[i]! - right[i]!;
    }
    return left.length - right.length;
  });
}

export const placeName = (place: PlaceRef | null) => (place ? [place.propertyName, ...place.path].join('/') : 'no place');
