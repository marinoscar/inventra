import { Injectable } from '@nestjs/common';
import type { Principal } from '@marinoscar/platform-api/core';
import { Prisma } from '@prisma/client';

import { PrismaService } from '../../prisma/prisma.service';
import { inHousehold } from '../catalog/catalog.scope';
import { TextMatchRegistry } from '../text-match';
import { PlacesService } from '../places/places.service';
import type { ListInventoryQuery } from './inventory.schemas';
import { sellerKey, todayIn } from './return-by';

export interface InventoryPlace {
  id: string;
  /** The property's name, then the names from its top place down to this one. */
  path: string[];
  quantity: number;
}

/** One product's stock, or one asset. */
export interface InventoryRow {
  productId: string;
  assetId: string | null;
  name: string;
  category: string | null;
  kind: 'asset' | 'stock';
  totalQuantity: number;
  unit: string;
  low: boolean;
  places: InventoryPlace[];
  /** How much of `totalQuantity` has no place. */
  unplacedQuantity: number;
  /** `YYYY-MM-DD`: the first date among what is still held. */
  nextExpiry: string | null;
  lastConfirmedAt: Date | null;
}

export interface Found {
  total: number;
  product_id: string | null;
  asset_id: string | null;
  name: string;
  category_id: string | null;
  kind: 'asset' | 'stock';
  quantity: number;
  unplaced_quantity: number;
  unit: string;
  low: boolean;
  asset_place_id: string | null;
  next_expiry: string | null;
  last_confirmed_at: Date | null;
}

const SORT_COLUMNS = {
  name: Prisma.sql`lower(name)`,
  kind: Prisma.sql`kind`,
  quantity: Prisma.sql`quantity`,
  lastConfirmed: Prisma.sql`last_confirmed_at`,
  expiry: Prisma.sql`next_expiry`,
  added: Prisma.sql`added_at`,
} as const;

function orderBy(sort: ListInventoryQuery['sort']): Prisma.Sql {
  const descending = sort.startsWith('-');
  const column = SORT_COLUMNS[sort.replace('-', '') as keyof typeof SORT_COLUMNS];
  const direction = descending ? Prisma.sql`DESC` : Prisma.sql`ASC`;
  // The ids make the order total, so a row is never on two pages or on none.
  return Prisma.sql`${column} ${direction} NULLS LAST, lower(name), product_id, asset_id NULLS FIRST`;
}

/** `%` and `_` in what a person typed are letters, not wildcards. */
const contains = (text: string) => `%${text.replace(/[\\%_]/g, '\\$&')}%`;

/**
 * `WITH held AS (...), things AS (...)`: a row per product's stock and per
 * asset, also for search, which joins its index to it. `inside` are the places
 * `in_places` answers for.
 */
export function thingsCte(orgId: string, inside: string[]): Prisma.Sql {
  return Prisma.sql`
      WITH held AS (
        SELECT product_id,
               sum(quantity) AS quantity,
               min(expires_on) FILTER (WHERE quantity > 0) AS next_expiry,
               max(last_confirmed_at) AS last_confirmed_at,
               bool_or(place_id IS NULL AND quantity > 0) AS unplaced,
               sum(quantity) FILTER (WHERE place_id IS NULL) AS unplaced_quantity,
               coalesce(bool_or(place_id = ANY(${inside}::uuid[]) AND quantity > 0), false) AS in_places
        FROM stock_lots
        WHERE org_id = ${orgId}::uuid
        GROUP BY product_id
      ),
      things AS (
        SELECT p.id AS product_id, NULL::uuid AS asset_id, p.name, p.name AS product_name, p.category_id, 'stock' AS kind,
               coalesce(h.quantity, 0) AS quantity, p.unit,
               coalesce(coalesce(h.quantity, 0) < p.keep_at_least, false) AS low,
               NULL::uuid AS asset_place_id, h.next_expiry, h.last_confirmed_at,
               p.archived_at IS NOT NULL AS archived,
               coalesce(h.unplaced, false) AS unplaced, coalesce(h.in_places, false) AS in_places,
               coalesce(h.unplaced_quantity, 0) AS unplaced_quantity, p.created_at AS added_at
        FROM products p
        LEFT JOIN held h ON h.product_id = p.id
        WHERE p.org_id = ${orgId}::uuid
          -- An emptied lot holds nothing: it does not keep a stock row beside the product's assets.
          AND (coalesce(h.quantity, 0) > 0 OR p.keep_at_least > 0
               OR NOT EXISTS (SELECT 1 FROM assets a WHERE a.org_id = p.org_id AND a.product_id = p.id))
        UNION ALL
        SELECT p.id, a.id, coalesce(a.name, p.name), p.name, p.category_id, 'asset',
               1, p.unit, false, a.place_id, NULL::date, a.last_confirmed_at,
               a.archived_at IS NOT NULL OR p.archived_at IS NOT NULL,
               a.place_id IS NULL, coalesce(a.place_id = ANY(${inside}::uuid[]), false),
               CASE WHEN a.place_id IS NULL THEN 1 ELSE 0 END, a.created_at
        FROM assets a
        JOIN products p ON p.org_id = a.org_id AND p.id = a.product_id
        WHERE a.org_id = ${orgId}::uuid
      )`;
}

/** Whether one of this row's things has a purchase line that matches. */
const boughtThat = (orgId: string, condition: Prisma.Sql) => Prisma.sql`EXISTS (
  SELECT 1 FROM purchase_lines pl
  JOIN purchases pu ON pu.org_id = pl.org_id AND pu.id = pl.purchase_id
  LEFT JOIN stock_lots sl ON sl.org_id = pl.org_id AND sl.id = pl.lot_id
  LEFT JOIN seller_return_windows w ON w.org_id = pu.org_id AND w.seller_key = lower(pu.seller)
  WHERE pl.org_id = ${orgId}::uuid AND ${condition}
    AND (pl.asset_id = matched_things.asset_id OR (matched_things.asset_id IS NULL AND sl.product_id = matched_things.product_id)))`;

const daysFromToday = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

/**
 * The household's things as one list: a row per product's stock and a row per
 * asset. A product with neither lots nor assets is a stock row of 0, so that it
 * can still be found.
 */
@Injectable()
export class InventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly places: PlacesService,
    private readonly matches: TextMatchRegistry,
  ) {}

  async list(principal: Principal, query: ListInventoryQuery) {
    const { page, pageSize, propertyId, placeId, q, archived } = query;
    // Words also find by trait, code, place and with a typing mistake, as search does.
    const matched = q ? await this.matches.matching(principal, q, archived) : [];
    return inHousehold(this.prisma, principal, async (tx, orgId) => {
      const within = propertyId || placeId ? await this.places.within(tx, { propertyId, placeId }) : null;
      const found = await this.find(tx, orgId, query, within, matched);
      const total = found[0]?.total ?? 0;
      const items = await this.rows(
        tx,
        found.filter((row): row is Found & { product_id: string } => row.product_id !== null),
      );
      return { items, total, page, pageSize, totalPages: Math.ceil(total / pageSize) };
    });
  }

  /**
   * One statement: groups lots by product, adds the assets, filters, counts and
   * cuts the page. An empty page still returns one row, holding the count.
   */
  private find(tx: Prisma.TransactionClient, orgId: string, query: ListInventoryQuery, within: string[] | null, matched: string[]): Promise<Found[]> {
    const { kind, category, noPlace, low, expiringWithinDays, archived, q, sort, page, pageSize, seller, returnable, timeZone } = query;
    const inside = within ?? [];
    const filters = [Prisma.sql`archived = ${archived}`];
    if (kind) filters.push(Prisma.sql`kind = ${kind}`);
    if (category) filters.push(Prisma.sql`category_id = ${category}`);
    if (within) filters.push(Prisma.sql`in_places`);
    if (noPlace) filters.push(Prisma.sql`unplaced`);
    if (low) filters.push(Prisma.sql`low`);
    if (expiringWithinDays !== undefined) filters.push(Prisma.sql`next_expiry <= ${daysFromToday(expiringWithinDays)}::date`);
    if (q) filters.push(Prisma.sql`(name ILIKE ${contains(q)} OR product_name ILIKE ${contains(q)} OR coalesce(asset_id, product_id) = ANY(${matched}::uuid[]))`);

    if (seller) filters.push(boughtThat(orgId, Prisma.sql`lower(pu.seller) = ${sellerKey(seller)}`));
    if (returnable) filters.push(boughtThat(orgId, Prisma.sql`coalesce(pu.return_by, pu.purchased_on + w.days) >= ${todayIn(timeZone)}::date`));

    return tx.$queryRaw<Found[]>`
      ${thingsCte(orgId, inside)},
      matched AS (
        SELECT * FROM things AS matched_things WHERE ${Prisma.join(filters, ' AND ')}
      ),
      paged AS (
        SELECT *, row_number() OVER (ORDER BY ${orderBy(sort)}) AS position
        FROM matched
        ORDER BY position
        LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}
      )
      SELECT counted.total, paged.product_id, paged.asset_id, paged.name, paged.category_id, paged.kind,
             paged.quantity::float8 AS quantity, paged.unplaced_quantity::float8 AS unplaced_quantity, paged.unit, paged.low, paged.asset_place_id,
             paged.next_expiry::text AS next_expiry, paged.last_confirmed_at
      FROM (SELECT count(*)::int AS total FROM matched) AS counted
      LEFT JOIN paged ON true
      ORDER BY paged.position`;
  }

  /** Adds where each row of the page is: one query for the lots, one for the places' names. */
  async rows(tx: Prisma.TransactionClient, found: (Found & { product_id: string })[]): Promise<InventoryRow[]> {
    const stockIds = found.filter((row) => row.kind === 'stock').map((row) => row.product_id);
    const amounts = await tx.stockLot.groupBy({
      by: ['productId', 'placeId'],
      where: { productId: { in: stockIds }, placeId: { not: null }, quantity: { gt: 0 } },
      _sum: { quantity: true },
    });
    const names = await this.places.locate(tx, [
      ...amounts.map((amount) => amount.placeId as string),
      ...found.flatMap((row) => row.asset_place_id ?? []),
    ]);
    const place = (id: string, quantity: number): InventoryPlace => {
      const ref = names.get(id);
      return { id, path: ref ? [ref.propertyName, ...ref.path] : [], quantity };
    };
    const inOrder = (a: InventoryPlace, b: InventoryPlace) => a.path.join('/').localeCompare(b.path.join('/'));

    return found.map((row) => ({
      productId: row.product_id,
      assetId: row.asset_id,
      name: row.name,
      category: row.category_id,
      kind: row.kind,
      totalQuantity: row.quantity,
      unplacedQuantity: row.unplaced_quantity,
      unit: row.unit,
      low: row.low,
      places:
        row.kind === 'asset'
          ? row.asset_place_id
            ? [place(row.asset_place_id, 1)]
            : []
          : amounts
              .filter((amount) => amount.productId === row.product_id)
              .map((amount) => place(amount.placeId as string, amount._sum.quantity?.toNumber() ?? 0))
              .sort(inOrder),
      nextExpiry: row.next_expiry,
      lastConfirmedAt: row.last_confirmed_at,
    }));
  }
}
