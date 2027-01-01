import type { Asset, Lot, PlaceRef, ProductDetail } from '../pages/inventory/itemApi';
import type { Movement, MovementLine, MovementPage } from '../pages/inventory/movementApi';

// Invented items for the item screens' tests.

export const closet: PlaceRef = { id: 'closet', propertyId: 'h', propertyName: 'Hillside house', path: ['Hall closet'] };
export const shelfB: PlaceRef = { id: 'b', propertyId: 'h', propertyName: 'Hillside house', path: ['Utility room', 'Shelf B'] };

export const lot = (over: Partial<Lot> & Pick<Lot, 'id' | 'quantity'>): Lot => ({
  state: 'sealed',
  place: null,
  openedOn: null,
  expiresOn: null,
  acquiredOn: null,
  lastConfirmedAt: null,
  ...over,
});

export const asset = (over: Partial<Asset> = {}): Asset => ({
  id: 'a1',
  productId: 'drill',
  name: null,
  serialNumber: 'SN-INVENTED-1',
  condition: 'working',
  place: closet,
  acquiredOn: null,
  lastConfirmedAt: null,
  archivedAt: null,
  updatedAt: '2027-01-01T00:00:00.000Z',
  ...over,
});

export const bulb = (over: Partial<ProductDetail> = {}): ProductDetail => ({
  id: 'bulb',
  name: 'LED bulb, E26, warm white',
  description: null,
  usedFor: 'Lights a lamp',
  brand: null,
  model: null,
  categoryId: 'lighting',
  attributes: { base: 'E26', power: 8, color: 2700 },
  extraDetails: [],
  unit: 'each',
  keepAtLeast: 4,
  archivedAt: null,
  updatedAt: '2027-01-01T00:00:00.000Z',
  totalQuantity: 6,
  lots: [
    lot({ id: 'l1', quantity: 4, place: shelfB, lastConfirmedAt: '2026-12-12T12:00:00.000Z' }),
    lot({ id: 'l2', quantity: 2, place: closet, state: 'open', expiresOn: '2028-06-30' }),
  ],
  assets: [],
  facts: [
    { productId: 'bulb', assetId: null, lotId: null, field: 'attributes.base', source: 'stated' },
    { productId: 'bulb', assetId: null, lotId: null, field: 'attributes.power', source: 'inferred' },
  ],
  ...over,
});

export const drill = (over: Partial<ProductDetail> = {}): ProductDetail =>
  bulb({
    id: 'drill',
    name: 'Invented drill',
    usedFor: null,
    categoryId: 'tools',
    attributes: { power_source: 'battery' },
    keepAtLeast: null,
    totalQuantity: 0,
    lots: [],
    assets: [asset()],
    facts: [],
    ...over,
  });

export const line = (over: Partial<MovementLine> = {}): MovementLine => ({
  lotId: 'l1',
  assetId: null,
  productId: 'bulb',
  productName: 'LED bulb, E26, warm white',
  delta: 4,
  fromPlace: null,
  toPlace: shelfB,
  balanceAfter: 4,
  ...over,
});

export const movement = (over: Partial<Movement> = {}): Movement => ({
  id: 'm1',
  kind: 'receive',
  quantity: 4,
  note: null,
  via: 'web',
  occurredAt: '2026-12-12T12:00:00.000Z',
  createdAt: '2026-12-12T12:00:00.000Z',
  actor: { id: 'u1', name: 'Person A' },
  lines: [line()],
  undoesId: null,
  undoneById: null,
  undoable: true,
  ...over,
});

export const history = (items: Movement[], over: Partial<MovementPage> = {}): MovementPage => ({
  items,
  total: items.length,
  page: 1,
  pageSize: 10,
  totalPages: items.length ? 1 : 0,
  ...over,
});
