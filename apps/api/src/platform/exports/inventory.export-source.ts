// =============================================================================
// The household's inventory as one readable export
// =============================================================================
//
// The platform's `org-data` source already carries every household model (kind
// `org` in the ownership registry) as raw columns. This source is the shaped
// one: a row per stock lot and per asset with its full place path, and a list
// of the household's files.
//
// THE FILES THEMSELVES ARE NOT IN ANY EXPORT. The platform's writers write
// tables only (no `Bytes`, no access to the store), so neither this export nor
// `org-data` holds a photo or document. Each file is listed with its name and
// id, and the `how_to_download` column says how to get it. Download before the
// household is removed: removal deletes the files.
//
// Reads through `ctx.db` (the BYPASS client), so EVERY query filters on
// `orgId: ctx.subjectId`; that filter is the household boundary. Pages by id
// and never writes.
// =============================================================================

import { CATEGORIES, type AttributeDefinition, type Attributes } from '@app/shared';
import type { ExportCell, ExportColumn, ExportContext, ExportRow, ExportSource, ExportTable } from '@marinoscar/platform-api/exports';
import { z } from 'zod';

import { getCategory, readAttributes } from '../../domain/catalog/categories';
import { byId, lineage } from '../../domain/places/place-tree';

export const inventoryExportRequestSchema = z.object({}).strict();

type InventoryExportRequest = z.infer<typeof inventoryExportRequestSchema>;

/** A calendar day (`@db.Date` is stored at midnight UTC). */
const day = (value: Date | null): string | null => value?.toISOString().slice(0, 10) ?? null;
const instant = (value: Date | null): string | null => value?.toISOString() ?? null;

/**
 * One column per attribute key and fixed unit: `width` in inches and `width` in
 * centimetres are not the same column. A category added to `@app/shared` gets
 * its columns with no change here.
 */
function attributeColumnKey({ key, unit }: AttributeDefinition): string {
  return `attribute_${key}${unit ? `_${unit}` : ''}`.toLowerCase();
}

function attributeColumns(): ExportColumn[] {
  const columns = new Map<string, ExportColumn>();
  for (const definition of CATEGORIES.flatMap((category) => category.attributes)) {
    const key = attributeColumnKey(definition);
    const type = definition.type === 'number' ? 'number' : definition.type === 'boolean' ? 'boolean' : 'string';
    const existing = columns.get(key);
    if (existing) {
      if (existing.type !== type) columns.set(key, { ...existing, type: 'string' });
      continue;
    }
    columns.set(key, { key, label: definition.unit ? `${definition.label} (${definition.unit})` : definition.label, type });
  }
  return [...columns.values()];
}

const column = (key: string, label: string, type: ExportColumn['type'] = 'string'): ExportColumn => ({ key, label, type });

const INVENTORY_COLUMNS: readonly ExportColumn[] = [
  column('kind', 'Kind'),
  column('id', 'Id'),
  column('product_id', 'Product id'),
  column('name', 'Name'),
  column('category', 'Category'),
  column('brand', 'Brand'),
  column('model', 'Model'),
  column('serial_number', 'Serial number'),
  column('codes', 'Codes'),
  column('quantity', 'Quantity', 'number'),
  column('unit', 'Unit'),
  column('condition', 'Condition'),
  column('state', 'State'),
  column('property', 'Property'),
  column('place', 'Place'),
  column('acquired_on', 'Acquired on', 'date'),
  column('opened_on', 'Opened on', 'date'),
  column('expires_on', 'Expires on', 'date'),
  column('last_confirmed_at', 'Last confirmed at', 'datetime'),
  column('archived', 'Archived', 'boolean'),
  column('added_at', 'Added at', 'datetime'),
  column('source', 'How it is known'),
  ...attributeColumns(),
  column('other_attributes', 'Other attributes'),
  column('extra_details', 'Extra details'),
];

const FILE_COLUMNS: readonly ExportColumn[] = [
  column('evidence_id', 'Evidence id'),
  column('file_id', 'File id'),
  column('file_name', 'File name'),
  column('title', 'Title'),
  column('kind', 'Kind'),
  column('mime_type', 'Type'),
  column('size_bytes', 'Size in bytes', 'number'),
  column('taken_on', 'Taken on', 'date'),
  column('added_at', 'Added at', 'datetime'),
  column('supports', 'Supports'),
  column('how_to_download', 'How to download (the file is not in this export)'),
];

const howToDownload = (evidenceId: string) =>
  `Signed in to this household, open GET /api/evidence/${evidenceId}/url: the link it returns works for 5 minutes. Removing the household deletes the file.`;

const text = (values: ReadonlyArray<string | null | undefined>): string | null => values.filter(Boolean).join('; ') || null;

interface ProductRecord {
  id: string;
  name: string;
  brand: string | null;
  model: string | null;
  unit: string;
  categoryId: string | null;
  categoryVersion: number | null;
  attributes: unknown;
  extraDetails: unknown;
  archivedAt: Date | null;
  codes: { kind: string; code: string }[];
  facts: { field: string; source: string }[];
}

interface Holding {
  id: string;
  productId: string;
  placeId: string | null;
  createdAt: Date;
  acquiredOn: Date | null;
  lastConfirmedAt: Date | null;
  facts: { field: string; source: string }[];
  // An asset's own.
  name?: string | null;
  serialNumber?: string | null;
  condition?: string;
  archivedAt?: Date | null;
  // A lot's own.
  quantity?: { toString(): string };
  state?: string;
  openedOn?: Date | null;
  expiresOn?: Date | null;
}

type Places = (placeId: string | null) => { property: string | null; place: string | null };

/** Every place of the household, with its full path. A household's tree is small. */
async function placesOf(ctx: ExportContext): Promise<Places> {
  const orgId = ctx.subjectId;
  const [properties, places] = await Promise.all([
    ctx.db.property.findMany({ where: { orgId }, select: { id: true, name: true } }),
    ctx.db.place.findMany({ where: { orgId }, select: { id: true, parentId: true, propertyId: true, name: true } }),
  ]);
  const propertyName = new Map<string, string>(properties.map((row: { id: string; name: string }) => [row.id, row.name]));
  const tree = byId(places as { id: string; parentId: string | null; propertyId: string; name: string }[]);
  return (placeId) => {
    const chain = placeId ? lineage(tree, placeId) : [];
    if (chain.length === 0) return { property: null, place: null };
    return { property: propertyName.get(chain[0]!.propertyId) ?? null, place: chain.map((node) => node.name).join(' > ') };
  };
}

const factsSelect = { select: { field: true, source: true }, orderBy: { field: 'asc' as const } };

const PRODUCT_SELECT = {
  id: true,
  name: true,
  brand: true,
  model: true,
  unit: true,
  categoryId: true,
  categoryVersion: true,
  attributes: true,
  extraDetails: true,
  archivedAt: true,
  codes: { select: { kind: true, code: true }, orderBy: { code: 'asc' as const } },
  facts: factsSelect,
};

const HOLDING_SELECT = {
  id: true,
  productId: true,
  placeId: true,
  createdAt: true,
  acquiredOn: true,
  lastConfirmedAt: true,
  facts: factsSelect,
};

const HOLDINGS = [
  { kind: 'asset', delegate: 'asset', select: { ...HOLDING_SELECT, name: true, serialNumber: true, condition: true, archivedAt: true } },
  { kind: 'stock', delegate: 'stockLot', select: { ...HOLDING_SELECT, quantity: true, state: true, openedOn: true, expiresOn: true } },
] as const;

function row(kind: 'asset' | 'stock', holding: Holding, product: ProductRecord, where: ReturnType<Places>): ExportRow {
  const known = [...new Map([...product.facts, ...holding.facts].map((fact) => [fact.field, fact.source]))];
  const attributes: Record<string, ExportCell> = {};
  const other: string[] = [];
  const definition = product.categoryId ? getCategory(product.categoryId) : undefined;
  const stored = product.categoryId
    ? readAttributes(product.categoryId, product.categoryVersion ?? 1, product.attributes as Attributes).attributes
    : (product.attributes as Attributes);
  for (const [key, value] of Object.entries(stored)) {
    const attribute = definition?.attributes.find((candidate) => candidate.key === key);
    if (attribute) attributes[attributeColumnKey(attribute)] = value;
    else other.push(`${key}: ${value}`);
  }
  return {
    ...attributes,
    kind,
    id: holding.id,
    product_id: product.id,
    name: holding.name ?? product.name,
    category: definition?.label ?? product.categoryId,
    brand: product.brand,
    model: product.model,
    serial_number: holding.serialNumber ?? null,
    codes: text(product.codes.map((code) => `${code.kind}: ${code.code}`)),
    quantity: kind === 'asset' ? 1 : Number(String(holding.quantity)),
    unit: product.unit,
    condition: holding.condition ?? null,
    state: holding.state ?? null,
    ...where,
    acquired_on: day(holding.acquiredOn),
    opened_on: day(holding.openedOn ?? null),
    expires_on: day(holding.expiresOn ?? null),
    last_confirmed_at: instant(holding.lastConfirmedAt),
    archived: Boolean(holding.archivedAt ?? product.archivedAt),
    added_at: instant(holding.createdAt),
    source: text(known.map(([field, source]) => `${field}: ${source}`)),
    other_attributes: text(other),
    extra_details: text((product.extraDetails as { label: string; value: string }[]).map((detail) => `${detail.label}: ${detail.value}`)),
  };
}

/** One household's rows of a table, a page at a time, by id. */
async function* pages<T extends { id: string }>(ctx: ExportContext, delegate: string, select: object): AsyncGenerator<T[]> {
  const orgId = ctx.subjectId;
  let after: string | undefined;
  for (;;) {
    const page = (await ctx.db[delegate].findMany({
      where: after === undefined ? { orgId } : { orgId, id: { gt: after } },
      select,
      orderBy: { id: 'asc' },
      take: ctx.pageSize,
    })) as T[];
    if (page.length > 0) yield page;
    if (page.length < ctx.pageSize) return;
    after = page[page.length - 1]!.id;
  }
}

async function* inventoryRows(ctx: ExportContext): AsyncGenerator<ExportRow> {
  const places = await placesOf(ctx);
  for (const { kind, delegate, select } of HOLDINGS) {
    for await (const page of pages<Holding>(ctx, delegate, select)) {
      const products = (await ctx.db.product.findMany({
        where: { orgId: ctx.subjectId, id: { in: [...new Set(page.map((holding) => holding.productId))] } },
        select: PRODUCT_SELECT,
      })) as ProductRecord[];
      const productById = new Map(products.map((product) => [product.id, product]));
      for (const holding of page) yield row(kind, holding, productById.get(holding.productId)!, places(holding.placeId));
    }
  }
}

interface Named {
  name: string | null;
  product: { name: string };
}

interface FileRecord {
  id: string;
  storageObjectId: string;
  title: string | null;
  kind: string;
  mimeType: string;
  sizeBytes: number;
  takenOn: Date | null;
  createdAt: Date;
  object: { name: string };
  links: {
    product: { name: string } | null;
    asset: Named | null;
    lot: { product: { name: string } } | null;
    place: { name: string } | null;
    movement: { kind: string; occurredAt: Date } | null;
  }[];
}

const FILE_SELECT = {
  id: true,
  storageObjectId: true,
  title: true,
  kind: true,
  mimeType: true,
  sizeBytes: true,
  takenOn: true,
  createdAt: true,
  object: { select: { name: true } },
  links: {
    select: {
      product: { select: { name: true } },
      asset: { select: { name: true, product: { select: { name: true } } } },
      lot: { select: { product: { select: { name: true } } } },
      place: { select: { name: true } },
      movement: { select: { kind: true, occurredAt: true } },
    },
    orderBy: { id: 'asc' as const },
  },
};

function supports({ product, asset, lot, place, movement }: FileRecord['links'][number]): string | null {
  if (product) return `product: ${product.name}`;
  if (asset) return `asset: ${asset.name ?? asset.product.name}`;
  if (lot) return `stock: ${lot.product.name}`;
  if (place) return `place: ${place.name}`;
  return movement ? `history: ${movement.kind} on ${day(movement.occurredAt)}` : null;
}

async function* fileRows(ctx: ExportContext): AsyncGenerator<ExportRow> {
  for await (const page of pages<FileRecord>(ctx, 'evidence', FILE_SELECT)) {
    for (const file of page) {
      yield {
        evidence_id: file.id,
        file_id: file.storageObjectId,
        file_name: file.object.name,
        title: file.title,
        kind: file.kind,
        mime_type: file.mimeType,
        size_bytes: file.sizeBytes,
        taken_on: day(file.takenOn),
        added_at: instant(file.createdAt),
        supports: text(file.links.map(supports)),
        how_to_download: howToDownload(file.id),
      };
    }
  }
}

export const INVENTORY_EXPORT_SOURCE: ExportSource<InventoryExportRequest> = {
  id: 'inventory',
  scope: 'org',
  label: 'Inventory',
  description:
    "The household's inventory: a row per stock lot and per tracked thing with its place, and a list of its files. Photos and documents themselves are not included: the file list says how to download each one.",
  // What `GET /api/inventory` and `GET /api/evidence` enforce: whoever can read
  // the household's inventory can take a copy of it.
  permission: 'inventory:read',
  requestSchema: inventoryExportRequestSchema,
  formats: ['csv', 'xlsx', 'json'],
  columnTypes: ['string', 'number', 'boolean', 'date', 'datetime'],
  async *collect(ctx): AsyncGenerator<ExportTable> {
    yield { dataset: 'inventory', title: 'Inventory', columns: INVENTORY_COLUMNS, rows: inventoryRows(ctx) };
    yield { dataset: 'files', title: 'Files', columns: FILE_COLUMNS, rows: fileRows(ctx) };
  },
};
