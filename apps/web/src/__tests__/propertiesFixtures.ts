import type { Place, Property } from '../pages/properties/api';

// Invented homes for the properties tests.

export const property = (over: Partial<Property> & Pick<Property, 'id' | 'name'>): Property => ({
  kind: 'home',
  timeZone: null,
  sortOrder: 0,
  archivedAt: null,
  createdAt: '2027-01-01T00:00:00.000Z',
  updatedAt: '2027-01-01T00:00:00.000Z',
  placeCount: 0,
  ...over,
});

export const place = (over: Partial<Place> & Pick<Place, 'id' | 'name' | 'path'>): Place => ({
  propertyId: 'h',
  parentId: null,
  kind: 'room',
  sortOrder: 0,
  description: null,
  extraDetails: [],
  archivedAt: null,
  labelCode: over.id,
  depth: over.path.length,
  contents: { places: 0, lots: 0, assets: 0 },
  ...over,
});

export const house = property({ id: 'h', name: 'Hillside house', placeCount: 5 });
export const cabin = property({ id: 'c', name: 'Lake cabin', kind: 'cabin', placeCount: 1 });

export const housePlaces: Place[] = [
  place({ id: 'pantry', name: 'Pantry', path: ['Pantry'], contents: { places: 1, lots: 0, assets: 0 } }),
  place({ id: 'rack', name: 'Rack', parentId: 'pantry', path: ['Pantry', 'Rack'], kind: 'furniture', contents: { places: 1, lots: 0, assets: 0 } }),
  place({ id: 'shelf', name: 'Shelf 1', parentId: 'rack', path: ['Pantry', 'Rack', 'Shelf 1'], kind: 'shelf' }),
  place({ id: 'garage', name: 'Garage', path: ['Garage'], contents: { places: 1, lots: 0, assets: 0 } }),
  place({ id: 'gshelf', name: 'Shelf 1', parentId: 'garage', path: ['Garage', 'Shelf 1'], kind: 'shelf' }),
];

export const cabinPlaces: Place[] = [place({ id: 'loft', name: 'Loft', propertyId: 'c', path: ['Loft'] })];

export const pageOf = <T>(items: T[]) => ({ items, total: items.length, page: 1, pageSize: 100, totalPages: items.length ? 1 : 0 });

/** The canned answers for two properties. */
export const responses = {
  'GET /properties?archived=false&page=1&pageSize=100': pageOf([house, cabin]),
  'GET /properties?archived=true&page=1&pageSize=100': pageOf([]),
  'GET /properties/h/places': housePlaces,
  'GET /properties/c/places': cabinPlaces,
};
