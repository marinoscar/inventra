// The category registry: what the API validates a product's attributes against
// and what the web form draws its fields from. Plain data, defined once.
//
// To add a category, add one entry here and one row in
// apps/api/test/catalog/categories.spec.ts.
//
// A definition is never changed in place. A change to its attributes is a new
// `version` with a function in `upgrades`, keyed by the version it produces:
//   version: 2, upgrades: { 2: (old) => ({ ...old, socket: old.base }) }
// Reading applies the upgrades in memory; writing stores the new version.

const { unitsOf } = require('./units.js');

const text = (key, label) => ({ key, label, type: 'text' });
const number = (key, label, unit) => ({ key, label, type: 'number', ...(unit ? { unit } : {}) });
const choice = (key, label, choices) => ({ key, label, type: 'choice', choices });
const boolean = (key, label) => ({ key, label, type: 'boolean' });
/** A number whose unit the person picks: the number, then its unit (`unitKey` names it). */
const measure = (key, label, dimensions) => [
  { key, label, type: 'number', unitKey: `${key}_unit` },
  choice(`${key}_unit`, `${label} unit`, dimensions.flatMap(unitsOf)),
];

const POWER_SOURCES = ['battery', 'corded', 'gas', 'manual', 'other'];
const dimensions = (unit) => [number('width', 'Width', unit), number('height', 'Height', unit), number('depth', 'Depth', unit)];

const category = (id, label, icon, trackedAs, expires, attributes) => ({ id, version: 1, label, icon, trackedAs, expires, attributes });

function deepFreeze(value) {
  if (value && typeof value === 'object') Object.values(value).forEach(deepFreeze);
  return Object.freeze(value);
}

const CATEGORIES = deepFreeze([
  category('lighting', 'Lighting', 'lightbulb', 'stock', false, [
    choice('base', 'Base', ['E26', 'E12', 'GU10', 'G9', 'B22', 'E27', 'other']),
    number('power', 'Power', 'W'),
    number('color', 'Color', 'K'),
    text('shape', 'Shape'),
    boolean('dimmable', 'Dimmable'),
  ]),
  category('batteries', 'Batteries', 'battery', 'stock', true, [
    choice('size', 'Size', ['AA', 'AAA', 'C', 'D', '9V', 'CR2032', 'other']),
    text('chemistry', 'Chemistry'),
    boolean('rechargeable', 'Rechargeable'),
  ]),
  category('filters', 'Filters', 'filter', 'stock', false, [...dimensions('in'), text('rating', 'Rating')]),
  category('tools', 'Tools', 'tool', 'asset', false, [
    choice('power_source', 'Power source', POWER_SOURCES),
    number('voltage', 'Voltage', 'V'),
  ]),
  category('hardware', 'Hardware', 'hardware', 'stock', false, [
    choice('kind', 'Kind', ['screw', 'nail', 'anchor', 'fitting', 'other']),
    text('size', 'Size'),
    text('material', 'Material'),
  ]),
  category('supplies', 'Supplies', 'supplies', 'stock', true, [
    ...measure('package_size', 'Package size', ['mass', 'volume', 'length']),
    text('color', 'Color'),
  ]),
  category('appliances', 'Appliances', 'appliance', 'asset', false, [
    choice('power_source', 'Power source', POWER_SOURCES),
    number('voltage', 'Voltage', 'V'),
  ]),
  category('kitchen', 'Kitchen', 'kitchen', 'stock', false, [
    text('material', 'Material'),
    ...measure('capacity', 'Capacity', ['volume']),
  ]),
  category('furniture', 'Furniture', 'furniture', 'asset', false, [
    text('material', 'Material'),
    text('color', 'Color'),
    ...dimensions('cm'),
  ]),
  category('electronics', 'Electronics', 'electronics', 'asset', false, [
    text('connector', 'Connector'),
    number('voltage', 'Voltage', 'V'),
  ]),
  category('general', 'General', 'general', 'stock', false, []),
]);

/** Limits of attribute values and of an item's extra `{ label, value }` pairs. */
const ATTRIBUTE_TEXT_MAX = 300;
const EXTRA_DETAIL_LIMITS = Object.freeze({ count: 30, label: 60, value: 300 });

exports.CATEGORIES = CATEGORIES;
exports.ATTRIBUTE_TEXT_MAX = ATTRIBUTE_TEXT_MAX;
exports.EXTRA_DETAIL_LIMITS = EXTRA_DETAIL_LIMITS;
