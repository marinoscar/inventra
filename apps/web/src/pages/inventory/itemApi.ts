import { CATEGORIES, UNITS, type Attributes, type CategoryDefinition } from '@app/shared';
import { isPlatformApiError, type PlatformApiClient } from '@marinoscar/platform-web/core';

import type { PictureData } from '../../pictures/api';
import { listInventory, type InventoryRow } from './api';

// The item routes as the add and item screens call them. The API decides every
// rule; this file only names the routes, the shapes and how they read.

export type ItemKind = 'stock' | 'asset';
export type FactSource = 'inferred' | 'stated' | 'read' | 'observed';
export type AssetCondition = 'working' | 'needs_repair' | 'broken';

export interface PlaceRef {
  id: string;
  propertyId: string;
  propertyName: string;
  path: string[];
}

export interface Lot {
  id: string;
  quantity: number;
  state: string;
  place: PlaceRef | null;
  openedOn: string | null;
  expiresOn: string | null;
  acquiredOn: string | null;
  lastConfirmedAt: string | null;
}

export interface Asset {
  id: string;
  productId: string;
  name: string | null;
  serialNumber: string | null;
  condition: AssetCondition;
  place: PlaceRef | null;
  acquiredOn: string | null;
  lastConfirmedAt: string | null;
  archivedAt: string | null;
  updatedAt: string;
  /** The main picture; a thing without its own answers with its product's. */
  picture?: PictureData | null;
}

export interface Fact {
  productId: string | null;
  assetId: string | null;
  lotId: string | null;
  field: string;
  source: FactSource;
  /** The page it came from, when accepted from the web. */
  sourceUrl?: string | null;
  /** Who recorded it (null once they are gone), and when. */
  recordedBy?: { id: string; name: string | null } | null;
  recordedAt?: string;
}

export interface Product {
  id: string;
  name: string;
  description: string | null;
  usedFor: string | null;
  /** The words it is found by, with `usedFor`. */
  looks?: string | null;
  alsoCalled?: string[];
  labelText?: string | null;
  brand: string | null;
  model: string | null;
  categoryId: string | null;
  attributes: Attributes;
  extraDetails: Array<{ label: string; value: string }>;
  unit: string;
  keepAtLeast: number | null;
  archivedAt: string | null;
  updatedAt: string;
  /** The main picture. */
  picture?: PictureData | null;
}

export interface ProductDetail extends Product {
  totalQuantity: number;
  lots: Lot[];
  assets: Asset[];
  facts: Fact[];
}

export interface NewItem {
  kind: ItemKind;
  productId?: string;
  name?: string;
  categoryId?: string;
  attributes?: Attributes;
  keepAtLeast?: number;
  quantity?: number;
  placeId?: string;
  acquiredOn?: string;
  expiresOn?: string;
}

export interface ItemCreated {
  productId: string;
  lotId: string | null;
  assetId: string | null;
  /** The `receive` of something counted; one thing you track has none. */
  movementId: string | null;
  /** This add made the item itself, not more of one that was there. */
  createdProduct: boolean;
}

export const createItem = (api: PlatformApiClient, item: NewItem) => api.post<ItemCreated>('/inventory/items', item);

/** Takes back one add by hand. The server decides what that means for the item itself. */
export const undoItem = (api: PlatformApiClient, made: ItemCreated) => api.post<{ productArchived: boolean }>('/inventory/items/undo', made);

/** Things already here whose name contains `q`, one row per product. */
export async function similarItems(api: PlatformApiClient, q: string): Promise<InventoryRow[]> {
  const page = await listInventory(api, new URLSearchParams({ q, pageSize: '10' }));
  return [...new Map(page.items.map((row) => [row.productId, row])).values()];
}

export const getProduct = (api: PlatformApiClient, id: string) => api.get<ProductDetail>(`/products/${encodeURIComponent(id)}`);
export const getAsset = (api: PlatformApiClient, id: string) => api.get<Asset>(`/assets/${encodeURIComponent(id)}`);
export const updateProduct = (api: PlatformApiClient, id: string, patch: object) => api.patch<Product>(`/products/${id}`, patch);
export const updateAsset = (api: PlatformApiClient, id: string, patch: object) => api.patch<Asset>(`/assets/${id}`, patch);
export const setProductArchived = (api: PlatformApiClient, id: string, archived: boolean, keepStock = false) =>
  api.post<Product>(`/products/${id}/${archived ? `archive${keepStock ? '?keepStock=true' : ''}` : 'restore'}`);
export const setAssetArchived = (api: PlatformApiClient, id: string, archived: boolean) =>
  api.post<Asset>(`/assets/${id}/${archived ? 'archive' : 'restore'}`);

/** Where each part of a refused form is, by the API's field path. */
export type FieldErrors = Record<string, string>;

/** A failed save: what is wrong with which field, and what no field explains. */
export function saveErrors(error: unknown): { fields: FieldErrors; message: string | null } {
  if (!isPlatformApiError(error)) return { fields: {}, message: 'Could not reach the server. Try again.' };
  const issues = (error.details as { issues?: Array<{ path: string | string[]; message: string }> } | undefined)?.issues;
  if (issues?.length) {
    const fields = Object.fromEntries(issues.map(({ path, message }) => [Array.isArray(path) ? path.join('.') : path, message]));
    return { fields, message: null };
  }
  if (error.code === 'PLACE_ARCHIVED' || error.message === 'Place not found') {
    return { fields: { placeId: 'That place is archived or gone. Choose another.' }, message: null };
  }
  if (error.code === 'RECORD_CHANGED') {
    return { fields: {}, message: 'Someone changed this while you had it open. Close this and try again.' };
  }
  return { fields: {}, message: error.message };
}

export const categoryOf = (id: string | null): CategoryDefinition | undefined => CATEGORIES.find((category) => category.id === id);

/** A place inside its property, as an item screen names it. */
export const placeName = (path: string[]) => path.join(', ');

export const amount = (quantity: number, unit: string) => (unit === 'each' ? `${quantity}` : `${quantity} ${unit}`);

const shortDate = { month: 'short', day: 'numeric', year: 'numeric' } as const;
/** A date without a time (`2026-12-12`), which no time zone may shift. */
export const dateLabel = (date: string) =>
  new Intl.DateTimeFormat('en-US', { ...shortDate, timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));
export const timeLabel = (time: string) => new Intl.DateTimeFormat('en-US', shortDate).format(new Date(time));

export const CONDITIONS: Record<AssetCondition, string> = { working: 'Working', needs_repair: 'Needs repair', broken: 'Broken' };

/** A registry choice as a person reads it: `battery` is "Battery", `E26` stays. */
export const choiceLabel = (choice: string) => choice.charAt(0).toUpperCase() + choice.slice(1);

/** The category's values as text a form holds. */
export const formValues = (attributes: Attributes): Record<string, string> =>
  Object.fromEntries(Object.entries(attributes).map(([key, value]) => [key, String(value)]));

/** What the form holds, as the API takes it. Empty fields and a unit without its number are left out. */
export function toAttributes(categoryId: string, values: Record<string, string>): Attributes {
  const definitions = categoryOf(categoryId)?.attributes ?? [];
  const unitsWithoutNumber = new Set(definitions.flatMap((a) => (a.unitKey && !values[a.key]?.trim() ? [a.unitKey] : [])));
  return Object.fromEntries(
    definitions.flatMap<[string, string | number | boolean]>((attribute) => {
      const value = values[attribute.key]?.trim();
      if (!value || unitsWithoutNumber.has(attribute.key)) return [];
      if (attribute.type === 'number') return [[attribute.key, Number(value)]];
      if (attribute.type === 'boolean') return [[attribute.key, value === 'true']];
      return [[attribute.key, value]];
    }),
  );
}

/** The category's values of a saved product, as rows of label and value. */
export function attributeRows(product: Pick<Product, 'categoryId' | 'attributes'>) {
  const definitions = categoryOf(product.categoryId)?.attributes ?? [];
  const units = new Set(definitions.flatMap((a) => a.unitKey ?? []));
  return definitions.flatMap((attribute) => {
    const value = product.attributes[attribute.key];
    if (value === undefined || units.has(attribute.key)) return [];
    const picked = attribute.unitKey ? String(product.attributes[attribute.unitKey] ?? '') : '';
    const unit = attribute.unit ?? (UNITS as Record<string, { label: string }>)[picked]?.label ?? picked;
    const shown = attribute.type === 'choice' ? choiceLabel(String(value)) : value;
    const text = typeof value === 'boolean' ? (value ? 'Yes' : 'No') : `${shown}${unit ? ` ${unit}` : ''}`;
    return [{ field: `attributes.${attribute.key}`, label: attribute.label, value: text }];
  });
}
