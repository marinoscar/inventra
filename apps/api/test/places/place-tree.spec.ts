import { MAX_PLACE_DEPTH, branchHeight, branchIds, byId, lineage, makesCycle, treeOrder } from '../../src/domain/places/place-tree';
import { isTimeZone, movePlaceSchema, createPlaceSchema, listPlacesQuerySchema } from '../../src/domain/places/places.schemas';
import { newLabelCode } from '../../src/domain/places/places.service';

const node = (id: string, parentId: string | null, sortOrder = 0) => ({ id, parentId, name: id, sortOrder });

// pantry > shelf > box > tin, and a garage beside it.
const tree = [node('tin', 'box'), node('shelf', 'pantry'), node('pantry', null), node('box', 'shelf'), node('garage', null)];

describe('the tree of places', () => {
  it('finds the path from the top', () => {
    expect(lineage(byId(tree), 'tin').map((each) => each.id)).toEqual(['pantry', 'shelf', 'box', 'tin']);
  });

  it('takes the whole branch with a move', () => {
    expect(branchIds(tree, 'shelf').sort()).toEqual(['box', 'shelf', 'tin']);
    expect(branchHeight(tree, 'shelf')).toBe(3);
    expect(branchHeight(tree, 'garage')).toBe(1);
  });

  it('sees a cycle when a place would go inside itself or anything in it', () => {
    const map = byId(tree);
    expect(makesCycle(map, 'shelf', 'shelf')).toBe(true);
    expect(makesCycle(map, 'shelf', 'tin')).toBe(true);
    expect(makesCycle(map, 'shelf', 'garage')).toBe(false);
  });

  it('measures depth against the limit of 8 levels', () => {
    const chain = Array.from({ length: MAX_PLACE_DEPTH }, (_, i) => node(`l${i + 1}`, i === 0 ? null : `l${i}`));
    expect(lineage(byId(chain), 'l8')).toHaveLength(8);
    expect(lineage(byId(chain), 'l8').length + branchHeight(tree, 'garage')).toBeGreaterThan(MAX_PLACE_DEPTH);
  });

  it('lists parents before children and siblings by order, then name', () => {
    const rows = [node('b', null, 0), node('a', null, 0), node('z', null, -1), node('child', 'a')];
    expect(treeOrder(rows).map((each) => each.id)).toEqual(['z', 'a', 'child', 'b']);
  });
});

describe('the places schemas', () => {
  const propertyId = '00000000-0000-4000-8000-000000000001';

  it('trim names and refuse an empty or too long one', () => {
    expect(createPlaceSchema.parse({ propertyId, name: '  Pantry ', kind: 'room' }).name).toBe('Pantry');
    expect(createPlaceSchema.safeParse({ propertyId, name: '   ', kind: 'room' }).success).toBe(false);
    expect(createPlaceSchema.safeParse({ propertyId, name: 'x'.repeat(121), kind: 'room' }).success).toBe(false);
  });

  it('require a move to say where, null meaning the top', () => {
    expect(movePlaceSchema.safeParse({}).success).toBe(false);
    expect(movePlaceSchema.parse({ parentId: null })).toEqual({ parentId: null });
  });

  it('read ?archived as a word, not as any non-empty string', () => {
    expect(listPlacesQuerySchema.parse({}).archived).toBe(false);
    expect(listPlacesQuerySchema.parse({ archived: 'false' }).archived).toBe(false);
    expect(listPlacesQuerySchema.parse({ archived: 'true' }).archived).toBe(true);
    expect(listPlacesQuerySchema.safeParse({ archived: '0' }).success).toBe(false);
  });

  it('accept only a time zone that exists', () => {
    expect(isTimeZone('UTC')).toBe(true);
    expect(isTimeZone('America/Costa_Rica')).toBe(true);
    expect(isTimeZone('Mars/Olympus')).toBe(false);
    expect(isTimeZone('+02:00')).toBe(false);
  });

  it('make label codes of 16 unambiguous characters', () => {
    const codes = new Set(Array.from({ length: 200 }, newLabelCode));
    expect(codes.size).toBe(200);
    for (const code of codes) expect(code).toMatch(/^[23456789a-hjkmnp-z]{16}$/);
  });
});
