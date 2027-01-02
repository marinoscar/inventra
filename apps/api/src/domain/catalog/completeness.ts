/**
 * What is not yet known about an item, by its category. Worked out here, never
 * by a model. Pure.
 */
import { CATEGORIES } from '@app/shared';

export interface KnownItem {
  categoryId: string | null;
  brand: string | null;
  model: string | null;
  description: string | null;
  attributes: Record<string, unknown>;
  hasPhoto: boolean;
  hasPlace: boolean;
  hasPurchase: boolean;
  /** Of a thing tracked one by one; left out for something counted. */
  asset?: { serialNumber: string | null; hasWarranty: boolean };
}

export interface Missing {
  key: string;
  label: string;
}

/** Categories whose things carry a brand, a model, a serial number and a warranty. */
const BRANDED = ['lighting', 'batteries', 'filters', 'tools', 'appliances', 'electronics', 'kitchen', 'furniture', 'general'];
const MODELLED = ['lighting', 'filters', 'tools', 'appliances', 'electronics'];
const SERIAL = ['tools', 'appliances', 'electronics'];

export function missingOf(item: KnownItem): Missing[] {
  const id = item.categoryId ?? 'general';
  const missing: Missing[] = [];
  const ask = (empty: boolean, key: string, label: string) => {
    if (empty) missing.push({ key, label });
  };
  ask(Boolean(item.asset) && SERIAL.includes(id) && !item.asset!.serialNumber, 'serialNumber', 'Serial number');
  ask(BRANDED.includes(id) && !item.brand, 'brand', 'Brand');
  ask(MODELLED.includes(id) && !item.model, 'model', 'Model');
  ask(!item.description, 'description', 'Description');
  for (const { key, label } of CATEGORIES.find((each) => each.id === item.categoryId)?.attributes ?? []) {
    // A unit is asked with its number, not on its own.
    if (!key.endsWith('_unit')) ask(item.attributes[key] === undefined || item.attributes[key] === null, `attributes.${key}`, label);
  }
  ask(!item.hasPhoto, 'photo', 'Photo');
  ask(!item.hasPlace, 'place', 'Place');
  ask(!item.hasPurchase, 'purchase', 'Where you bought it');
  ask(Boolean(item.asset) && SERIAL.includes(id) && !item.asset!.hasWarranty, 'warranty', 'Warranty');
  return missing;
}
