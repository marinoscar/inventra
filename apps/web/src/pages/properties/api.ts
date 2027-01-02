import type { PlatformApiClient } from '@marinoscar/platform-web/core';

import type { ExtraDetail } from './ExtraDetailsFields';

// The places API as this app calls it. The API decides every rule; this file only
// names the routes and the shapes.

export type PropertyKind = 'home' | 'cabin' | 'storage' | 'other';
export type PlaceKind = 'room' | 'furniture' | 'shelf' | 'container' | 'outdoor' | 'other';

export interface Property {
  id: string;
  name: string;
  kind: PropertyKind;
  timeZone: string | null;
  sortOrder: number;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** Active places. */
  placeCount: number;
}

export interface Place {
  id: string;
  propertyId: string;
  parentId: string | null;
  name: string;
  kind: PlaceKind;
  sortOrder: number;
  description: string | null;
  extraDetails: ExtraDetail[];
  archivedAt: string | null;
  labelCode: string;
  depth: number;
  /** Names from the top place to this one; no property name. */
  path: string[];
  /** Direct contents. */
  contents: { places: number; lots: number; assets: number };
}

interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export const PROPERTY_KINDS: Record<PropertyKind, string> = { home: 'Home', cabin: 'Cabin', storage: 'Storage', other: 'Other' };

export const PLACE_KINDS: Record<PlaceKind, string> = {
  room: 'Room',
  furniture: 'Furniture',
  shelf: 'Shelf',
  container: 'Container',
  outdoor: 'Outdoor',
  other: 'Other',
};

export const NAME_MAX_LENGTH = 120;
export const DESCRIPTION_MAX_LENGTH = 500;

/** Every property, all pages: the active ones, or (`archived`) only the archived ones. */
export async function listProperties(api: PlatformApiClient, archived = false): Promise<Property[]> {
  const items: Property[] = [];
  let page = 1;
  let totalPages = 1;
  do {
    const result = await api.get<Page<Property>>(`/properties?archived=${archived}&page=${page}&pageSize=100`);
    items.push(...result.items);
    totalPages = result.totalPages;
    page += 1;
  } while (page <= totalPages);
  return items;
}

/** The flat tree of one property, parents before children. `archived` includes the archived places. */
export function listPlaces(api: PlatformApiClient, propertyId: string, archived = false): Promise<Place[]> {
  return api.get<Place[]>(`/properties/${propertyId}/places?archived=${archived}`);
}

export interface PropertyInput {
  name: string;
  kind: PropertyKind;
  timeZone?: string;
}

export const createProperty = (api: PlatformApiClient, input: PropertyInput) => api.post<Property>('/properties', input);
export const updateProperty = (api: PlatformApiClient, id: string, input: Partial<PropertyInput>) =>
  api.patch<Property>(`/properties/${id}`, input);
export const archiveProperty = (api: PlatformApiClient, id: string) => api.post<Property>(`/properties/${id}/archive`);
export const restoreProperty = (api: PlatformApiClient, id: string) => api.post<Property>(`/properties/${id}/restore`);

export interface PlaceInput {
  propertyId: string;
  parentId: string | null;
  name: string;
  kind: PlaceKind;
}

export const createPlace = (api: PlatformApiClient, input: PlaceInput) => api.post<Place>('/places', input);
export const updatePlace = (api: PlatformApiClient, id: string, input: { name: string; kind: PlaceKind; description?: string | null; extraDetails?: ExtraDetail[] }) =>
  api.patch<Place>(`/places/${id}`, input);
export const movePlace = (api: PlatformApiClient, id: string, target: { parentId: string | null; propertyId: string }) =>
  api.post<Place>(`/places/${id}/move`, target);
export const archivePlace = (api: PlatformApiClient, id: string) => api.post<Place>(`/places/${id}/archive`);
export const restorePlace = (api: PlatformApiClient, id: string) => api.post<Place>(`/places/${id}/restore`);
export const deletePlace = (api: PlatformApiClient, id: string) => api.delete<void>(`/places/${id}`);

/** The place a printed label opens. 404 for a code that is unknown, replaced or another household's. */
export const placeByLabel = (api: PlatformApiClient, code: string) =>
  api.get<{ id: string; propertyId: string }>(`/places/by-label/${encodeURIComponent(code)}`);

/** A new label code; the printed one stops working. */
export const replaceLabel = (api: PlatformApiClient, id: string) => api.post<Place>(`/places/${id}/label`);
