import { BadRequestException } from '@nestjs/common';
import { CATEGORIES, UNITS, type CategoryDefinition } from '@app/shared';

import {
  attributesSchema,
  extraDetailsSchema,
  getCategory,
  productAttributes,
  readAttributes,
  validateAttributes,
} from '../../src/domain/catalog/categories';

// One row per category: id, how it is tracked, whether it expires, its attribute keys.
const EXPECTED: Array<[string, 'stock' | 'asset', boolean, string[]]> = [
  ['lighting', 'stock', false, ['base', 'power', 'color', 'shape', 'dimmable']],
  ['batteries', 'stock', true, ['size', 'chemistry', 'rechargeable']],
  ['filters', 'stock', false, ['width', 'height', 'depth', 'rating']],
  ['tools', 'asset', false, ['power_source', 'voltage']],
  ['hardware', 'stock', false, ['kind', 'size', 'material']],
  ['supplies', 'stock', true, ['package_size', 'package_size_unit', 'color']],
  ['appliances', 'asset', false, ['power_source', 'voltage']],
  ['kitchen', 'stock', false, ['material', 'capacity', 'capacity_unit']],
  ['furniture', 'asset', false, ['material', 'color', 'width', 'height', 'depth']],
  ['electronics', 'asset', false, ['connector', 'voltage']],
  ['general', 'stock', false, []],
];

/** The issues of the 400 a call is refused with. */
function issues(call: () => unknown): Array<{ path: string; message: string }> {
  try {
    call();
  } catch (error) {
    expect(error).toBeInstanceOf(BadRequestException);
    return ((error as BadRequestException).getResponse() as { details: { issues: Array<{ path: string; message: string }> } }).details.issues;
  }
  throw new Error('expected a refusal');
}
const paths = (call: () => unknown) => issues(call).map((issue) => issue.path);

describe('the category definitions', () => {
  it('are the expected set', () => {
    expect(CATEGORIES.map((c) => [c.id, c.trackedAs, c.expires, c.attributes.map((a) => a.key)])).toEqual(EXPECTED);
  });

  it.each(CATEGORIES.map((definition) => [definition.id, definition] as const))('%s is valid', (_id, definition) => {
    expect(definition.label).toBeTruthy();
    expect(definition.icon).toBeTruthy();
    expect(Number.isInteger(definition.version) && definition.version >= 1).toBe(true);
    const keys = definition.attributes.map((attribute) => attribute.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (let version = 2; version <= definition.version; version += 1) expect(definition.upgrades?.[version]).toBeDefined();
    for (const attribute of definition.attributes) {
      expect(attribute.key).toMatch(/^[a-z][a-z0-9_]*$/);
      expect(attribute.label).toBeTruthy();
      expect(['text', 'number', 'choice', 'boolean']).toContain(attribute.type);
      expect(attribute.type === 'choice').toBe((attribute.choices?.length ?? 0) > 0);
      expect(new Set(attribute.choices).size).toBe(attribute.choices?.length ?? 0);
      if (attribute.unitKey) {
        const unit = definition.attributes.find((other) => other.key === attribute.unitKey);
        expect(unit?.choices?.every((id) => id in UNITS)).toBe(true);
      }
    }
    expect(() => attributesSchema(definition)).not.toThrow();
  });

  it('has unique ids and cannot be changed in place', () => {
    expect(new Set(CATEGORIES.map((c) => c.id)).size).toBe(CATEGORIES.length);
    expect(Object.isFrozen(getCategory('lighting')?.attributes[0])).toBe(true);
  });
});

describe('validateAttributes', () => {
  it('returns the values with the current version, trimmed and without empty ones', () => {
    expect(validateAttributes('lighting', { base: 'E26', power: 8, color: 2700, shape: ' A19 ', dimmable: null })).toEqual({
      categoryVersion: 1,
      attributes: { base: 'E26', power: 8, color: 2700, shape: 'A19' },
    });
    expect(validateAttributes('general', undefined).attributes).toEqual({});
  });

  it('names the field that fails', () => {
    expect(paths(() => validateAttributes('lighting', { base: 'E99' }))).toEqual(['attributes.base']);
    expect(paths(() => validateAttributes('lighting', { power: '8 W', dimmable: 'yes' }))).toEqual(['attributes.power', 'attributes.dimmable']);
    expect(paths(() => validateAttributes('tools', { voltage: -1 }))).toEqual(['attributes.voltage']);
    expect(paths(() => validateAttributes('general', []))).toEqual(['attributes']);
  });

  it('refuses unknown keys and unknown categories', () => {
    expect(paths(() => validateAttributes('lighting', { voltage: 120 }))).toEqual(['attributes.voltage']);
    expect(paths(() => validateAttributes('general', { a: 1, b: 2 }))).toEqual(['attributes.a', 'attributes.b']);
    expect(paths(() => validateAttributes('food', {}))).toEqual(['categoryId']);
  });

  it('asks for the unit of a measured value', () => {
    expect(paths(() => validateAttributes('supplies', { package_size: 5 }))).toEqual(['attributes.package_size_unit']);
    expect(validateAttributes('supplies', { package_size: 5, package_size_unit: 'l' }).attributes).toEqual({
      package_size: 5,
      package_size_unit: 'l',
    });
    expect(paths(() => validateAttributes('kitchen', { capacity: 2, capacity_unit: 'kg' }))).toEqual(['attributes.capacity_unit']);
  });

  it('requires a required attribute', () => {
    const definition: CategoryDefinition = { ...getCategory('general')!, attributes: [{ key: 'kind', label: 'Kind', type: 'text', required: true }] };
    expect(paths(() => validateAttributes(definition, {}))).toEqual(['attributes.kind']);
  });
});

describe('productAttributes', () => {
  it('takes no attributes without a category', () => {
    expect(productAttributes(null, { base: null })).toEqual({ categoryVersion: null, attributes: {} });
    expect(paths(() => productAttributes(null, { base: 'E26' }))).toEqual(['attributes.base']);
  });
});

describe('a version 1 record once version 2 exists', () => {
  const lighting = getCategory('lighting')!;
  const v2: CategoryDefinition = {
    ...lighting,
    version: 2,
    attributes: lighting.attributes.map((a) => (a.key === 'color' ? { ...a, key: 'color_temperature' } : a)),
    upgrades: { 2: ({ color, ...rest }) => ({ ...rest, ...(color === undefined ? {} : { color_temperature: color }) }) },
  };
  const stored = { base: 'E26', color: 2700 };
  const upgraded = { categoryVersion: 2, attributes: { base: 'E26', color_temperature: 2700 } };

  it('reads upgraded in memory, leaving the stored record alone', () => {
    expect(readAttributes(v2, 1, stored)).toEqual(upgraded);
    expect(stored).toEqual({ base: 'E26', color: 2700 });
  });

  it('is written as version 2', () => {
    expect(validateAttributes(v2, stored, 1)).toEqual(upgraded);
    expect(paths(() => validateAttributes(v2, stored))).toEqual(['attributes.color']);
    expect(paths(() => validateAttributes(v2, stored, 3))).toEqual(['categoryVersion']);
  });

  it('is returned as stored when the category or version is newer than this build', () => {
    expect(readAttributes('gone', 1, stored)).toEqual({ categoryVersion: 1, attributes: stored });
    expect(readAttributes('lighting', 9, stored)).toEqual({ categoryVersion: 9, attributes: stored });
  });
});

describe('extra details', () => {
  const pair = { label: 'Chuck size', value: '1/2 in' };

  it('takes up to 30 pairs within their limits', () => {
    expect(extraDetailsSchema.parse(Array(30).fill(pair))).toHaveLength(30);
    expect(extraDetailsSchema.safeParse([{ label: 'a'.repeat(60), value: 'b'.repeat(300) }]).success).toBe(true);
  });

  it.each([
    ['31 pairs', Array(31).fill(pair)],
    ['a long label', [{ ...pair, label: 'a'.repeat(61) }]],
    ['a long value', [{ ...pair, value: 'a'.repeat(301) }]],
    ['an empty label', [{ ...pair, label: ' ' }]],
    ['an unknown key', [{ ...pair, unit: 'in' }]],
  ])('refuses %s', (_name, value) => {
    expect(extraDetailsSchema.safeParse(value).success).toBe(false);
  });
});
