import { Injectable } from '@nestjs/common';
import { CATEGORIES, type Attributes } from '@app/shared';
import { Prisma } from '@prisma/client';

import { PlacesService } from '../places/places.service';
import { compactCode, normalize, words } from './query-parse';
import { partsHash } from './vectors';

/** One thing an entry says about its item, and what a result names as matched. */
export interface EntryField {
  field: string;
  label: string;
  value: string;
}

const PRODUCT = {
  name: true,
  description: true,
  looks: true,
  usedFor: true,
  alsoCalled: true,
  labelText: true,
  brand: true,
  model: true,
  categoryId: true,
  attributes: true,
  extraDetails: true,
  codes: { select: { code: true } },
} satisfies Prisma.ProductSelect;

type ProductRow = Prisma.ProductGetPayload<{ select: typeof PRODUCT }>;
type Paths = Awaited<ReturnType<PlacesService['locate']>>;

const TEXTS = [
  ['description', 'Description'],
  ['looks', 'Looks'],
  ['usedFor', 'Used for'],
  ['labelText', 'Label text'],
  ['brand', 'Brand'],
  ['model', 'Model'],
] as const;

function productFields(product: ProductRow): EntryField[] {
  const category = CATEGORIES.find((each) => each.id === product.categoryId);
  const attributes = product.attributes as Attributes;
  const fields: EntryField[] = [];
  const add = (field: string, label: string, value: string | null | undefined) => {
    if (value) fields.push({ field, label, value });
  };
  for (const [field, label] of TEXTS) add(field, label, product[field]);
  for (const other of product.alsoCalled) add('alsoCalled', 'Also called', other);
  add('category', 'Category', category?.label);
  for (const attribute of category?.attributes ?? []) {
    const value = attributes[attribute.key];
    // A unit picked beside a number is said with the number.
    if (value === undefined || value === false || category?.attributes.some((each) => each.unitKey === attribute.key)) continue;
    const unit = attribute.unitKey ? attributes[attribute.unitKey] : attribute.unit;
    const text = value === true ? attribute.label : unit ? `${value} ${unit}` : String(value);
    add(`attributes.${attribute.key}`, attribute.label, text);
  }
  for (const detail of product.extraDetails as unknown as { label: string; value: string }[]) {
    add('extraDetails', detail.label, detail.value);
  }
  for (const { code } of product.codes) add('codes', 'Code', code);
  return fields;
}

/** The value's words, and "8 W" also as "8w" so that both ways of typing it are found. */
const indexed = (value: string) => [...new Set([...words(value), ...words(value.replace(/(\d)\s+(?=\p{L}{1,3}\b)/gu, '$1'))])].join(' ');

/**
 * Writes the entries that are stale. Which ones those are, triggers say in the
 * transaction that changed a source, so no writer can forget.
 */
@Injectable()
export class SearchIndex {
  constructor(private readonly places: PlacesService) {}

  /** At most `limit` of the household's stale entries; how many were written. */
  async refresh(tx: Prisma.TransactionClient, orgId: string, limit: number): Promise<number> {
    const stale = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM search_entries WHERE org_id = ${orgId}::uuid AND stale LIMIT ${limit} FOR UPDATE SKIP LOCKED`;
    await this.reindex(tx, stale.map((entry) => entry.id));
    return stale.length;
  }

  /** Rebuilds these entries from their sources. */
  async reindex(tx: Prisma.TransactionClient, ids: readonly string[]): Promise<void> {
    if (ids.length === 0) return;
    const entries = await tx.searchEntry.findMany({
      where: { id: { in: [...ids] } },
      select: {
        id: true,
        productId: true,
        assetId: true,
        product: { select: { ...PRODUCT, lots: { where: { quantity: { gt: 0 } }, select: { placeId: true } } } },
        asset: { select: { name: true, serialNumber: true, placeId: true, product: { select: PRODUCT } } },
      },
    });
    const paths = await this.places.locate(
      tx,
      entries.flatMap(({ product, asset }) => [...(product?.lots ?? []).flatMap((lot) => lot.placeId ?? []), ...(asset?.placeId ? [asset.placeId] : [])]),
    );
    const bought = await tx.purchaseLine.findMany({
      where: {
        OR: [
          { assetId: { in: entries.flatMap((entry) => entry.assetId ?? []) } },
          { lot: { productId: { in: entries.flatMap((entry) => entry.productId ?? []) } } },
        ],
      },
      select: {
        assetId: true,
        unitPrice: true,
        lot: { select: { productId: true } },
        purchase: { select: { seller: true, orderNumber: true, invoiceNumber: true, purchasedOn: true } },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const rows = entries.flatMap(({ id, productId, assetId, product, asset }) => {
      const source = asset?.product ?? product;
      if (!source) return [];
      const title = asset?.name ?? source.name;
      const fields: EntryField[] = [{ field: 'name', label: 'Name', value: title }];
      if (title !== source.name) fields.push({ field: 'name', label: 'Name', value: source.name });
      fields.push(...productFields(source));
      if (asset?.serialNumber) fields.push({ field: 'serialNumber', label: 'Serial number', value: asset.serialNumber });
      fields.push(...placeFields(asset ? [asset.placeId] : (product?.lots ?? []).map((lot) => lot.placeId), paths));
      const lines = bought.filter((line) => (assetId ? line.assetId === assetId : line.lot?.productId === productId));
      fields.push(...purchaseFields(lines));
      const numbers = lines.flatMap((line) => [line.purchase.orderNumber, line.purchase.invoiceNumber]);
      const codes = [source.model, asset?.serialNumber, ...source.codes.map((each) => each.code), ...numbers]
        .flatMap((code) => (code ? [compactCode(code)] : []))
        .filter(Boolean);
      return [{ id, title: normalize(title), body: fields.map((each) => indexed(each.value)).join(' '), codes, fields, parts_hash: partsHash(fields) }];
    });
    await tx.$executeRaw`
      UPDATE search_entries AS e
      SET title = r.title, body = r.body, codes = ARRAY(SELECT jsonb_array_elements_text(r.codes)), fields = r.fields, parts_hash = r.parts_hash,
          stale = false, updated_at = now()
      FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) AS r(id uuid, title text, body text, codes jsonb, fields jsonb, parts_hash text)
      WHERE e.id = r.id`;
  }

  /** Marks everything of the household stale, and adds what has no entry. */
  async invalidate(tx: Prisma.TransactionClient, orgId: string): Promise<void> {
    await tx.$executeRaw`UPDATE search_entries SET stale = true WHERE org_id = ${orgId}::uuid`;
    await tx.$executeRaw`
      INSERT INTO search_entries (id, org_id, product_id)
      SELECT gen_random_uuid(), org_id, id FROM products WHERE org_id = ${orgId}::uuid
      ON CONFLICT (org_id, product_id) DO NOTHING`;
    await tx.$executeRaw`
      INSERT INTO search_entries (id, org_id, asset_id)
      SELECT gen_random_uuid(), org_id, id FROM assets WHERE org_id = ${orgId}::uuid
      ON CONFLICT (org_id, asset_id) DO NOTHING`;
  }
}

interface Bought {
  unitPrice: Prisma.Decimal | null;
  purchase: { seller: string | null; orderNumber: string | null; invoiceNumber: string | null; purchasedOn: Date | null };
}

/** Seller, date, price and numbers of every purchase of the thing, each once. */
function purchaseFields(lines: readonly Bought[]): EntryField[] {
  const fields = lines.flatMap(({ unitPrice, purchase }) => [
    { field: 'seller', label: 'Seller', value: purchase.seller },
    { field: 'purchasedOn', label: 'Bought', value: purchase.purchasedOn?.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) },
    { field: 'price', label: 'Price', value: unitPrice?.toFixed(2) },
    { field: 'orderNumber', label: 'Order', value: purchase.orderNumber },
    { field: 'invoiceNumber', label: 'Invoice', value: purchase.invoiceNumber },
  ]);
  return [...new Map(fields.flatMap((each) => (each.value ? [[`${each.field}:${each.value}`, each as EntryField] as const] : []))).values()];
}

function placeFields(placeIds: readonly (string | null)[], paths: Paths): EntryField[] {
  return [...new Set(placeIds)].flatMap((id) => {
    const place = id ? paths.get(id) : undefined;
    return place ? [{ field: 'place', label: 'Place', value: [place.propertyName, ...place.path].join(', ') }] : [];
  });
}
