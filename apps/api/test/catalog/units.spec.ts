// `packages/shared/units.js`, tested here because the package has no test runner.
import { UNITS, convert, unitsOf } from '@app/shared';

describe('units', () => {
  it.each(['mass', 'volume', 'length'] as const)('converts every %s unit to every other and back', (dimension) => {
    for (const from of unitsOf(dimension)) {
      for (const to of unitsOf(dimension)) expect(convert(convert(12.5, from, to), to, from)).toBeCloseTo(12.5, 9);
    }
  });

  it('knows the sizes', () => {
    expect(convert(1, 'lb', 'oz')).toBeCloseTo(16, 9);
    expect(convert(1, 'gal', 'cup')).toBeCloseTo(16, 9);
    expect(convert(1, 'ft', 'in')).toBeCloseTo(12, 9);
    expect(convert(2, 'l', 'ml')).toBe(2000);
  });

  it('refuses a conversion across dimensions', () => {
    for (const from of Object.keys(UNITS)) {
      for (const to of Object.keys(UNITS)) {
        if (UNITS[from].dimension !== UNITS[to].dimension) expect(() => convert(1, from, to)).toThrow(/Cannot convert/);
      }
    }
  });

  it('refuses an unknown unit and a value that is not a number', () => {
    expect(() => convert(1, 'stone', 'kg')).toThrow('Unknown unit "stone"');
    expect(() => convert(1, 'kg', 'toString')).toThrow(/Unknown unit/);
    expect(() => convert(Number.NaN, 'g', 'kg')).toThrow(/finite/);
  });
});
