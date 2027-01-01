// Units of measure, as plain data, used by the API and the web app. A value
// converts inside one dimension only (mass, volume, length): there is no
// conversion across dimensions, because that needs to know what the thing is.

/** `{ [id]: { dimension, label, factor } }`; `factor` is the size in the dimension's base unit (g, ml, mm). */
const UNITS = Object.freeze(
  Object.fromEntries(
    [
      ['g', 'mass', 'g', 1],
      ['kg', 'mass', 'kg', 1000],
      ['oz', 'mass', 'oz', 28.349523125],
      ['lb', 'mass', 'lb', 453.59237],
      ['ml', 'volume', 'ml', 1],
      ['l', 'volume', 'L', 1000],
      // US customary.
      ['fl_oz', 'volume', 'fl oz', 29.5735295625],
      ['cup', 'volume', 'cup', 236.5882365],
      ['gal', 'volume', 'gal', 3785.411784],
      ['mm', 'length', 'mm', 1],
      ['cm', 'length', 'cm', 10],
      ['m', 'length', 'm', 1000],
      ['in', 'length', 'in', 25.4],
      ['ft', 'length', 'ft', 304.8],
    ].map(([id, dimension, label, factor]) => [id, Object.freeze({ dimension, label, factor })]),
  ),
);

function unit(id) {
  if (!Object.hasOwn(UNITS, id)) throw new RangeError(`Unknown unit "${id}".`);
  return UNITS[id];
}

/** The ids of the units of one dimension. */
function unitsOf(dimension) {
  return Object.keys(UNITS).filter((id) => UNITS[id].dimension === dimension);
}

/** `value` in unit `from`, expressed in unit `to`. Throws on an unknown unit or across dimensions. */
function convert(value, from, to) {
  if (!Number.isFinite(value)) throw new RangeError('Only a finite number can be converted.');
  const source = unit(from);
  const target = unit(to);
  if (source.dimension !== target.dimension) {
    throw new RangeError(`Cannot convert ${source.dimension} (${from}) to ${target.dimension} (${to}).`);
  }
  return from === to ? value : (value * source.factor) / target.factor;
}

exports.UNITS = UNITS;
exports.unitsOf = unitsOf;
exports.convert = convert;
