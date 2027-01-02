// What a link points at, named as a person knows it. Each record is read from
// the context that owns it.
import type { PlatformApiClient } from '@marinoscar/platform-web/core';

import type { PictureData } from '../../pictures/api';
import type { Place } from '../properties/api';
import { propertyUrl } from '../properties/tree';
import { assetRows } from './AssetPage';
import type { Target } from './evidenceApi';
import { productRows, type DetailRow } from './ItemPage';
import { amount, dateLabel, getAsset, getProduct, placeName, type Fact, type Lot } from './itemApi';

export interface TargetRecord extends Target {
  name: string;
  /** The record's screen; null when there is none or it cannot be read. */
  href: string | null;
  picture: PictureData | null;
  categoryId: string | null;
  rows: DetailRow[];
  facts: Fact[];
}

const bare = (target: Target, name: string, href: string | null = null): TargetRecord => ({
  ...target,
  name,
  href,
  picture: null,
  categoryId: null,
  rows: [],
  facts: [],
});

function lotRows(lot: Lot, unit: string): DetailRow[] {
  const dates = [
    ['acquiredOn', 'Bought', lot.acquiredOn],
    ['openedOn', 'Opened', lot.openedOn],
    ['expiresOn', 'Expires', lot.expiresOn],
  ] as const;
  return [
    { field: 'quantity', label: 'Quantity', value: amount(lot.quantity, unit) },
    ...(lot.place ? [{ field: 'placeId', label: 'Place', value: placeName(lot.place.path) }] : []),
    ...dates.flatMap(([field, label, date]) => (date ? [{ field, label, value: dateLabel(date) }] : [])),
  ];
}

async function read(api: PlatformApiClient, target: Target): Promise<TargetRecord> {
  const { key, id } = target;
  if (key === 'placeId') {
    const place = await api.get<Place>(`/places/${encodeURIComponent(id)}`);
    return bare(target, placeName(place.path), propertyUrl(place.propertyId, place.id));
  }
  if (key === 'movementId') return bare(target, 'A change in the history');
  if (key === 'purchaseId') {
    const { seller } = await api.get<{ seller: string | null }>(`/purchases/${encodeURIComponent(id)}`);
    return bare(target, seller ? `Purchase from ${seller}` : 'A purchase');
  }
  const lot = key === 'lotId' ? await api.get<Lot & { productId: string }>(`/lots/${encodeURIComponent(id)}`) : null;
  const asset = key === 'assetId' ? await getAsset(api, id) : null;
  const product = await getProduct(api, asset?.productId ?? lot?.productId ?? id);
  const facts = product.facts.filter((fact) => fact[key as 'productId' | 'assetId' | 'lotId'] === id);
  const base = { ...target, categoryId: product.categoryId, facts };
  if (asset) {
    return {
      ...base,
      name: asset.name ?? product.name,
      href: `/inventory/assets/${id}`,
      picture: asset.picture ?? null,
      rows: assetRows(asset, product.facts),
    };
  }
  const href = `/inventory/products/${product.id}`;
  const picture = product.picture ?? null;
  if (lot) {
    const rows = lotRows(lot, product.unit).map((row) => ({ ...row, fact: facts.find((fact) => fact.field === row.field) }));
    return { ...base, name: product.name, href, picture, rows };
  }
  return { ...base, name: product.name, href, picture, rows: productRows(product, product.facts) };
}

/** A record that cannot be read (gone, or not allowed) still has its row. */
export const readTarget = (api: PlatformApiClient, target: Target): Promise<TargetRecord> =>
  read(api, target).catch(() => bare(target, 'Something you cannot open'));

const FIELDS: Record<string, string> = {
  name: 'Name',
  unit: 'Unit',
  codes: 'Code',
  quantity: 'Quantity',
  placeId: 'Place',
  acquiredOn: 'Bought',
  openedOn: 'Opened',
  expiresOn: 'Expires',
};

/** The detail a link proves, as words: "Bought Dec 12, 2026", "Brand: Halden". */
export function detailText(record: TargetRecord | undefined, field: string): string {
  const row = record?.rows.find((each) => each.field === field);
  if (!row) return FIELDS[field] ?? field;
  return ['acquiredOn', 'openedOn', 'expiresOn'].includes(field) ? `${row.label} ${row.value}` : `${row.label}: ${row.value}`;
}
