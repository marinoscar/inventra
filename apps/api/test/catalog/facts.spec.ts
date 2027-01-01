import { FACT_SOURCES, nextSource } from '../../src/domain/catalog/facts.rules';
import { written } from '../../src/domain/catalog/fields';
import { createAssetSchema } from '../../src/domain/catalog/assets.schemas';
import { createProductSchema, updateProductSchema } from '../../src/domain/catalog/products.schemas';
import { createLotSchema, updateLotSchema } from '../../src/domain/stock/lots.schemas';

const ID = '00000000-0000-4000-8000-000000000001';
const STAMP = '2027-01-01T00:00:00.000Z';

describe('sources of a fact', () => {
  it('are ordered weakest first', () => {
    expect(FACT_SOURCES).toEqual(['inferred', 'stated', 'read', 'observed']);
  });

  it('take any source for a field nothing is known about', () => {
    for (const source of FACT_SOURCES) expect(nextSource(undefined, source, true)).toBe(source);
  });

  it('take a source as strong or stronger, and keep the stronger one otherwise', () => {
    FACT_SOURCES.forEach((current, have) => {
      FACT_SOURCES.forEach((incoming, get) => {
        expect([current, incoming, nextSource(current, incoming, false)]).toEqual([current, incoming, get >= have ? incoming : null]);
      });
    });
  });

  it("let only a person's own word replace a stronger source, and only with a new value", () => {
    expect(nextSource('observed', 'stated', true)).toBe('stated');
    expect(nextSource('read', 'stated', true)).toBe('stated');
    expect(nextSource('observed', 'read', true)).toBeNull();
    expect(nextSource('stated', 'inferred', true)).toBeNull();
    expect(nextSource('observed', 'stated', false)).toBeNull();
  });

  it('are written only for what changed, unless a person checked the thing', () => {
    const before = { name: 'A', placeId: 'p', acquiredOn: '2027-01-01' };
    const after = { name: 'A', placeId: null, acquiredOn: '2027-01-01' };
    expect(written(before, after, ['name', 'placeId', 'acquiredOn'])).toEqual([{ field: 'placeId', changed: true, cleared: true }]);
    expect(written(before, after, ['name'], true)).toEqual([{ field: 'name', changed: false, cleared: false }]);
  });
});

describe('inventory input', () => {
  it('refuses a quantity on an asset', () => {
    expect(createAssetSchema.safeParse({ productId: ID }).success).toBe(true);
    expect(createAssetSchema.safeParse({ productId: ID, quantity: 2 }).success).toBe(false);
  });

  it('refuses a quantity or a place in a change to a lot, and an empty change', () => {
    expect(updateLotSchema.safeParse({ updatedAt: STAMP, state: 'open' }).success).toBe(true);
    expect(updateLotSchema.safeParse({ updatedAt: STAMP, state: 'open', quantity: 2 }).success).toBe(false);
    expect(updateLotSchema.safeParse({ updatedAt: STAMP, placeId: ID }).success).toBe(false);
    expect(updateLotSchema.safeParse({ updatedAt: STAMP }).success).toBe(false);
    expect(updateLotSchema.safeParse({ state: 'open' }).success).toBe(false);
  });

  it('takes a first quantity above zero with at most three decimals, and real dates', () => {
    const lot = (extra: object) => createLotSchema.safeParse({ productId: ID, quantity: 1, ...extra }).success;
    expect(lot({ quantity: 0.125 })).toBe(true);
    for (const quantity of [0, -1, 0.0001, 1e9]) expect(lot({ quantity })).toBe(false);
    expect(lot({ expiresOn: '2027-02-28' })).toBe(true);
    expect(lot({ expiresOn: '2027-02-30' })).toBe(false);
  });

  it('holds a product to its shape limits', () => {
    const product = (extra: object) => createProductSchema.safeParse({ name: 'Glue', ...extra }).success;
    expect(product({ alsoCalled: Array.from({ length: 9 }, (_, i) => `n${i}`) })).toBe(false);
    expect(product({ extraDetails: Array.from({ length: 31 }, () => ({ label: 'a', value: 'b' })) })).toBe(false);
    expect(product({ extraDetails: [{ label: 'x'.repeat(61), value: 'b' }] })).toBe(false);
    expect(product({ attributes: { nested: { a: 1 } } })).toBe(false);
    expect(product({ codes: [{ kind: 'ean13', code: '123' }] })).toBe(false);
    expect(product({ codes: [{ kind: 'qr', code: 'a' }, { kind: 'qr', code: 'a' }] })).toBe(false);
    expect(product({ quantity: 1 })).toBe(false);
    expect(updateProductSchema.safeParse({ updatedAt: STAMP }).success).toBe(false);
  });
});
