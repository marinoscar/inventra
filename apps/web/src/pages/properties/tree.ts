import type { Place, Property } from './api';

// Reading the flat place list the API returns. Display only: no rule lives here.

export const placeIndex = (places: readonly Place[]) => new Map(places.map((place) => [place.id, place]));

/** The place and its ancestors, top first. */
export function lineage(index: Map<string, Place>, id: string): Place[] {
  const chain: Place[] = [];
  let place = index.get(id);
  while (place && !chain.includes(place)) {
    chain.unshift(place);
    place = place.parentId === null ? undefined : index.get(place.parentId);
  }
  return chain;
}

/** Whether `id` is `branchId` or anything inside it. */
export const isInBranch = (index: Map<string, Place>, id: string, branchId: string) =>
  lineage(index, id).some((place) => place.id === branchId);

/** Archived itself, or inside something that is. */
export const isArchived = (index: Map<string, Place>, id: string) => lineage(index, id).some((place) => place.archivedAt !== null);

/** The direct children of `parentId` (null: the top places), in the order the API sent them. */
export const childrenOf = (places: readonly Place[], parentId: string | null) => places.filter((place) => place.parentId === parentId);

export const fullPath = (property: Pick<Property, 'name'>, place?: Pick<Place, 'path'>) =>
  [property.name, ...(place?.path ?? [])].join(' › ');

export const propertyUrl = (propertyId: string, placeId?: string | null) =>
  placeId ? `/properties/${propertyId}/places/${placeId}` : `/properties/${propertyId}`;

export const labelsUrl = (propertyId: string, placeId?: string, only = false) =>
  `/properties/${propertyId}/labels${placeId ? `?place=${placeId}${only ? '&only=1' : ''}` : ''}`;

export const placesLabel = (n: number) => `${n} ${n === 1 ? 'place' : 'places'}`;
