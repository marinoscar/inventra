// What is missing of an item, per category.
import { missingOf, type KnownItem } from '../../src/domain/catalog/completeness';

const empty: KnownItem = { categoryId: null, brand: null, model: null, description: null, attributes: {}, hasPhoto: false, hasPlace: false, hasPurchase: false };
const keys = (changes: Partial<KnownItem>) => missingOf({ ...empty, ...changes }).map((each) => each.key);
const thing = { asset: { serialNumber: null, hasWarranty: false } };

it.each([
  ['tools', ['serialNumber', 'brand', 'model', 'description', 'attributes.power_source', 'attributes.voltage', 'photo', 'place', 'purchase', 'warranty']],
  ['furniture', ['brand', 'description', 'attributes.material', 'attributes.color', 'attributes.width', 'attributes.height', 'attributes.depth', 'photo', 'place', 'purchase']],
  ['hardware', ['description', 'attributes.kind', 'attributes.size', 'attributes.material', 'photo', 'place', 'purchase']],
  ['supplies', ['description', 'attributes.package_size', 'attributes.color', 'photo', 'place', 'purchase']],
])('%s', (categoryId, missing) => {
  expect(keys({ categoryId, ...thing })).toEqual(missing);
});

it('asks no serial number of something counted, and nothing of what is known', () => {
  expect(keys({ categoryId: 'tools' })).not.toContain('serialNumber');
  const full = { categoryId: 'general', brand: 'Halden', description: 'Invented', hasPhoto: true, hasPlace: true, hasPurchase: true };
  expect(keys(full)).toEqual([]);
});
