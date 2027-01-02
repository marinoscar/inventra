import { Injectable } from '@nestjs/common';
import type { Principal } from '@marinoscar/platform-api/core';
import { JobsService } from '@marinoscar/platform-api/jobs';
import { Prisma } from '@prisma/client';

import { PrismaService } from '../../prisma/prisma.service';
import { inHousehold } from '../catalog/catalog.scope';
import { PlacesService } from '../places/places.service';
import { InventoryService, thingsCte, type Found, type InventoryRow } from '../stock/inventory.service';
import { compactCode, oneTypoApart, readFacts, terms, words, type Facts, type NamedPlace, type Understood } from './query-parse';
import { SearchIndex, type EntryField } from './search-index';
import { SEARCH_REBUILD_JOB, SEARCH_REINDEX_JOB } from './search.jobs';
import type { SearchQuery } from './search.schemas';

/** What a search writes itself before it answers; a job does the rest. */
const REFRESH_NOW = 200;

export interface SearchResult extends Pick<InventoryRow, 'productId' | 'assetId' | 'name' | 'category' | 'totalQuantity' | 'unit' | 'places' | 'unplacedQuantity'> {
  matchedOn: EntryField[];
  /** `exact`: every word was found, or the code. `related`: some were. */
  tier: 'exact' | 'related';
}

/** One typed word and what is looked for in its place: itself, or its corrections. */
interface Term {
  typed: string;
  looked: string[];
  /** A long word nothing holds or corrects: a name spelled nearly like it will do. */
  close?: boolean;
}

interface Hit extends Found {
  fields: EntryField[];
  exact: boolean;
  exact_total: number;
}

const tsquery = (term: Term) => term.looked.map((word) => `'${word}':*`).join(' | ');
const stem = (word: string) => (word.length > 3 ? word.replace(/(ies|es|s|y)$/, '') : word);

/** The fields whose words start with a looked-for word; the name when only its spelling was close. */
function matchedOn(fields: EntryField[], looked: readonly string[]): EntryField[] {
  const seen = new Map<string, EntryField>();
  for (const each of fields) {
    const own = words(`${each.value} ${each.value.replace(/(\d)\s+(?=\p{L}{1,3}\b)/gu, '$1')}`);
    if (!seen.has(each.label) && looked.some((word) => own.some((value) => value.startsWith(stem(word))))) seen.set(each.label, each);
  }
  return seen.size ? [...seen.values()] : looked.length ? fields.slice(0, 1) : [];
}

/**
 * Finds things by name and trait, with a typing mistake, and with AI off. The
 * page, the command line and the agent all call `search`.
 */
@Injectable()
export class SearchService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly places: PlacesService,
    private readonly index: SearchIndex,
    private readonly jobs: JobsService,
  ) {}

  async search(principal: Principal, query: SearchQuery) {
    const { page, pageSize } = query;
    await this.refresh(principal);
    return inHousehold(this.prisma, principal, async (tx, orgId) => {
      const facts = readFacts(query.q, await this.namedPlaces(tx));
      const wanted = await this.correct(tx, orgId, terms(facts.rest));
      const code = compactCode(facts.rest);
      // Something to look for: words, a fact, or a choice in "Narrow it down".
      const asked = wanted.length > 0 || facts.understood.length > 0 || Boolean(query.category || query.propertyId || query.placeId);
      const found = asked ? await this.find(tx, orgId, query, facts, wanted, code) : [];
      const total = found[0]?.total ?? 0;
      const hits = found.filter((row): row is Hit & { product_id: string } => row.product_id !== null);
      const rows = await this.inventory.rows(tx, hits);
      const looked = wanted.flatMap((term) => term.looked);
      const items: SearchResult[] = rows.map((row, at) => ({
        productId: row.productId,
        assetId: row.assetId,
        name: row.name,
        category: row.category,
        totalQuantity: row.totalQuantity,
        unit: row.unit,
        places: row.places,
        unplacedQuantity: row.unplacedQuantity,
        matchedOn: matchedOn(hits[at]!.fields, looked),
        tier: hits[at]!.exact ? 'exact' : 'related',
      }));
      const understood: Understood[] = facts.understood;
      return { items, total, exactTotal: found[0]?.exact_total ?? 0, page, pageSize, totalPages: Math.ceil(total / pageSize), understood };
    });
  }

  /** Queues the household's index to be made again. */
  async rebuild(principal: Principal): Promise<void> {
    await inHousehold(this.prisma, principal, async (_tx, orgId) => orgId).then((orgId) => this.enqueue(SEARCH_REBUILD_JOB, orgId));
  }

  /** What changed since the last search is found by this one. */
  private async refresh(principal: Principal): Promise<void> {
    const [orgId, written] = await inHousehold(this.prisma, principal, async (tx, org) => [org, await this.index.refresh(tx, org, REFRESH_NOW)] as const);
    if (written === REFRESH_NOW) await this.enqueue(SEARCH_REINDEX_JOB, orgId);
  }

  private async enqueue(type: string, orgId: string): Promise<void> {
    await this.jobs.enqueue({ type, reason: 'rerun', subjectType: 'search_index', subjectId: orgId, payload: { orgId }, orgId });
  }

  private async namedPlaces(tx: Prisma.TransactionClient): Promise<NamedPlace[]> {
    const directory = await this.places.directory(tx);
    return directory.flatMap((property) => [
      { kind: 'property' as const, id: property.id, name: property.name },
      ...property.places.map(({ id, name }) => ({ kind: 'place' as const, id, name })),
    ]);
  }

  /**
   * A word that nothing holds is taken as a typing mistake and replaced by the
   * household's own words that are one letter, or one swap, away.
   */
  private async correct(tx: Prisma.TransactionClient, orgId: string, typed: string[]): Promise<Term[]> {
    const wanted: Term[] = typed.map((word) => ({ typed: word, looked: [word] }));
    for (const term of wanted) {
      if (!/^\p{L}{3,}$/u.test(term.typed)) continue;
      const [held] = await tx.$queryRaw<{ held: boolean }[]>`
        SELECT EXISTS (SELECT 1 FROM search_entries WHERE org_id = ${orgId}::uuid AND tsv @@ to_tsquery('simple', ${tsquery(term)})) AS held`;
      if (held!.held) continue;
      const near = await tx.$queryRaw<{ word: string }[]>`
        SELECT DISTINCT word FROM search_entries, unnest(tsvector_to_array(tsv)) AS word
        WHERE org_id = ${orgId}::uuid AND length(word) BETWEEN ${term.typed.length - 1}::int AND ${term.typed.length + 1}::int`;
      const close = near.map((row) => row.word).filter((word) => /^[\p{L}\p{N}]+$/u.test(word) && oneTypoApart(term.typed, word));
      // Trigrams say nothing about a short word.
      if (close.length) term.looked = close;
      else term.close = term.typed.length >= 5;
    }
    return wanted;
  }

  /** Filters by the facts, then ranks: the code, every word, the most words, the spelling as typed, the name. */
  private async find(
    tx: Prisma.TransactionClient,
    orgId: string,
    { category, propertyId, placeId, page, pageSize }: SearchQuery,
    facts: Facts,
    wanted: Term[],
    code: string,
  ): Promise<Hit[]> {
    const filters = [Prisma.sql`NOT t.archived`];
    const inside: string[] = [];
    const within = async (scope: { propertyId?: string; placeId?: string }) => this.places.within(tx, scope);
    if (propertyId || placeId) {
      inside.push(...(await within({ propertyId, placeId })));
      filters.push(Prisma.sql`t.in_places`);
    }
    if (facts.places) {
      const named: string[] = [];
      for (const { kind, id } of facts.places) named.push(...(await within(kind === 'place' ? { placeId: id } : { propertyId: id })));
      filters.push(
        Prisma.sql`(t.asset_place_id = ANY(${named}::uuid[]) OR (t.asset_id IS NULL AND EXISTS (
          SELECT 1 FROM stock_lots l WHERE l.org_id = ${orgId}::uuid AND l.product_id = t.product_id AND l.quantity > 0 AND l.place_id = ANY(${named}::uuid[]))))`,
      );
    }
    if (category) filters.push(Prisma.sql`t.category_id = ${category}`);
    if (facts.quantity) {
      const { op, than } = facts.quantity;
      filters.push(op === 'more' ? Prisma.sql`t.quantity > ${than}` : Prisma.sql`t.quantity < ${than}`);
    }
    if (facts.acquired) {
      const { from, before } = facts.acquired;
      const during = (column: Prisma.Sql) => Prisma.sql`${column} >= ${from}::date AND ${column} < ${before}::date`;
      filters.push(Prisma.sql`(
        (t.asset_id IS NULL AND EXISTS (SELECT 1 FROM stock_lots l WHERE l.org_id = ${orgId}::uuid AND l.product_id = t.product_id AND ${during(Prisma.sql`l.acquired_on`)}))
        OR EXISTS (SELECT 1 FROM assets a WHERE a.org_id = ${orgId}::uuid AND a.id = t.asset_id AND ${during(Prisma.sql`a.acquired_on`)}))`);
    }
    const queries = wanted.map(tsquery);
    const typed = wanted.map((term) => term.typed);
    const nearly = wanted.filter((term) => term.close).map((term) => term.typed);
    const looked = wanted.flatMap((term) => term.looked);

    return tx.$queryRaw<Hit[]>`
      ${thingsCte(orgId, inside)},
      -- Built once, not once per item. The English form also finds "battery" for "batteries".
      wanted AS MATERIALIZED (
        SELECT to_tsquery('simple', q.query) || plainto_tsquery('english', q.typed) AS query,
               CASE WHEN q.typed = ANY(${nearly}::text[]) THEN q.typed END AS nearly
        FROM unnest(${queries}::text[], ${typed}::text[]) AS q(query, typed)
      ),
      scored AS (
        SELECT t.*, e.fields, coalesce(${code} <> '' AND ${code} = ANY(e.codes), false) AS coded,
               (SELECT count(*) FROM wanted w WHERE e.tsv @@ w.query OR w.nearly <% e.title)::int AS hits,
               (SELECT count(*) FROM unnest(${looked}::text[]) AS l(word) WHERE strpos(e.title, l.word) > 0)::int AS in_title
        FROM things t
        JOIN search_entries e
          ON e.org_id = ${orgId}::uuid AND (e.asset_id = t.asset_id OR (t.asset_id IS NULL AND e.product_id = t.product_id))
        WHERE ${Prisma.join(filters, ' AND ')}
      ),
      matched AS (
        SELECT *, (coded OR hits = ${wanted.length}) AS exact
        FROM scored
        WHERE coded OR hits > 0 OR ${wanted.length} = 0
      ),
      paged AS (
        SELECT *, row_number() OVER (ORDER BY coded DESC, exact DESC, hits DESC, in_title DESC, lower(name), product_id, asset_id NULLS FIRST) AS position
        FROM matched
        ORDER BY position
        LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}
      )
      SELECT counted.total, counted.exact_total, paged.product_id, paged.asset_id, paged.name, paged.category_id, paged.kind,
             paged.quantity::float8 AS quantity, paged.unplaced_quantity::float8 AS unplaced_quantity, paged.unit, paged.low, paged.asset_place_id,
             paged.next_expiry::text AS next_expiry, paged.last_confirmed_at, paged.fields, paged.exact
      FROM (SELECT count(*)::int AS total, count(*) FILTER (WHERE exact)::int AS exact_total FROM matched) AS counted
      LEFT JOIN paged ON true
      ORDER BY paged.position`;
  }
}
