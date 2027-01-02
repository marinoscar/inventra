import { Injectable, type OnModuleInit } from '@nestjs/common';
import type { Principal } from '@marinoscar/platform-api/core';
import { JobsService } from '@marinoscar/platform-api/jobs';
import { Prisma } from '@prisma/client';

import { PrismaService } from '../../prisma/prisma.service';
import { inHousehold } from '../catalog/catalog.scope';
import { TextMatchRegistry, type TextMatcher } from '../text-match';
import { PlacesService } from '../places/places.service';
import { InventoryService, thingsCte, type Found, type InventoryRow } from '../stock/inventory.service';
import { compactCode, normalize, oneTypoApart, readFacts, terms, words, type Facts, type NamedPlace, type Understood } from './query-parse';
import { SearchIndex, type EntryField } from './search-index';
import { SEARCH_PARSE_FEATURE_ID } from '../../platform/ai/search.features';
import { merge } from './merge';
import { meaningOff, SearchAi, type Meaning } from './search-ai.service';
import { PARSE_INSTRUCTIONS, PARSE_SCHEMA_NAME, parseSchema, type Parsed } from './search.ai';
import { enqueueEmbed } from './search.jobs';
import { SEARCH_REBUILD_JOB, SEARCH_REINDEX_JOB } from './search.job-types';
import type { NotThisOne, SearchQuery } from './search.schemas';
import { SearchVectors } from './search-vectors';
import { EMBEDDING, SIMILARITY_BEST, type Part } from './vectors';

/** What a search writes itself before it answers; a job does the rest. */
const REFRESH_NOW = 200;

export interface SearchResult extends Pick<InventoryRow, 'productId' | 'assetId' | 'name' | 'category' | 'totalQuantity' | 'unit' | 'places' | 'unplacedQuantity'> {
  matchedOn: EntryField[];
  /** `exact` is a best match; `related` fits some words, or the meaning but not the facts. */
  tier: 'exact' | 'related';
  /** Why it was found, in words of the item: "Finds studs behind a wall", "Bought Dec 12". */
  reasons: string[];
}

/** How near in meaning a result is looked for, how far the words are, how many words make a sentence. */
const NEAR_MOST = 30;
/** Every hit of the words is wanted: its totals and pages are the answer's own. */
const EVERY = 1_000_000;
const SENTENCE_WORDS = 4;

/** One typed word and what is looked for in its place: itself, or its corrections. */
interface Term {
  typed: string;
  looked: string[];
  /** A long word nothing holds or corrects: a name spelled nearly like it will do. */
  close?: boolean;
}

export interface Hit extends Found {
  entry_id: string;
  product_id: string;
  fields: EntryField[];
  exact: boolean;
  /** The code, model or serial number was typed. */
  coded: boolean;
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
export class SearchService implements TextMatcher, OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly places: PlacesService,
    private readonly index: SearchIndex,
    private readonly jobs: JobsService,
    private readonly vectors: SearchVectors,
    private readonly ai: SearchAi,
    private readonly matchers: TextMatchRegistry,
  ) {}

  onModuleInit(): void {
    this.matchers.register(this);
  }

  /** The things these words find, for a list that filters and sorts them itself: those with every word, else with any. */
  async matching(principal: Principal, q: string, archived: boolean): Promise<string[]> {
    await this.refresh(principal);
    return inHousehold(this.prisma, principal, async (tx, orgId) => {
      const facts = readFacts(q, await this.namedPlaces(tx), new Date(), await this.sellerNames(tx));
      const wanted = await this.correct(tx, orgId, terms(facts.rest));
      if (!wanted.length && !facts.understood.length) return [];
      const every = { page: 1, pageSize: EVERY, archived };
      const { rows, exactTotal } = await this.find(tx, orgId, every, facts, wanted, compactCode(facts.rest));
      return rows.filter((hit) => hit.exact || exactTotal === 0).map((hit) => hit.asset_id ?? hit.product_id);
    });
  }

  async search(principal: Principal, query: SearchQuery) {
    await this.refresh(principal);
    if (query.meaning && query.q) return this.withMeaning(principal, query);
    return this.byWords(principal, query);
  }

  /** "Not this one": counted on the entry, and nothing else. */
  async notThisOne(principal: Principal, { productId, assetId }: NotThisOne): Promise<void> {
    await inHousehold(this.prisma, principal, (tx, orgId) =>
      tx.searchEntry.updateMany({ where: assetId ? { orgId, assetId } : { orgId, productId }, data: { rejectedCount: { increment: 1 } } }),
    );
  }

  private async byWords(principal: Principal, query: SearchQuery, meaning?: Meaning) {
    const { page, pageSize } = query;
    return inHousehold(this.prisma, principal, async (tx, orgId) => {
      const facts = readFacts(query.q, await this.namedPlaces(tx), new Date(), await this.sellerNames(tx));
      const wanted = await this.correct(tx, orgId, terms(facts.rest));
      const code = compactCode(facts.rest);
      // Something to look for: words, a fact, or a choice in "Narrow it down".
      const asked = wanted.length > 0 || facts.understood.length > 0 || Boolean(query.category || query.propertyId || query.placeId);
      const hits = asked ? await this.find(tx, orgId, query, facts, wanted, code) : { rows: [], total: 0, exactTotal: 0 };
      const looked = wanted.flatMap((term) => term.looked);
      const items = await this.results(tx, hits.rows, looked, (hit) => (hit.exact ? 'exact' : 'related'), facts);
      const { total, exactTotal } = hits;
      return { items, total, exactTotal, page, pageSize, totalPages: Math.ceil(total / pageSize), understood: facts.understood as Understood[], wanted: null as string | null, meaning: meaning ?? null };
    });
  }

  /**
   * The words' list and the meaning's, merged. For a sentence a small model
   * first splits off the facts. Any AI failure answers with the words alone.
   */
  private async withMeaning(principal: Principal, query: SearchQuery) {
    const { page, pageSize } = query;
    const userId = principal.userId;
    const { orgId, places, sellers, model } = await inHousehold(this.prisma, principal, async (tx, org) => ({
      orgId: org,
      places: await this.namedPlaces(tx),
      sellers: await this.sellerNames(tx),
      model: await this.vectors.serving(tx, org),
    }));
    // A new model's vectors are asked for even if the old model can no longer answer.
    if (model.model !== EMBEDDING.model || model.dimensions !== EMBEDDING.dimensions) await enqueueEmbed(this.jobs, orgId, userId);
    const facts = readFacts(query.q, places, new Date(), sellers);
    let wanted: string | null = null;
    let vector: Float32Array;
    try {
      if (words(query.q).length >= SENTENCE_WORDS) {
        const parsed = await this.understand(userId, orgId, query.q);
        wanted = parsed?.wanted.trim().slice(0, 200) || null;
        if (parsed) addFilters(facts, parsed, query.q, places);
      }
      [vector] = (await this.ai.queryVectors(userId, orgId, [wanted ?? (facts.rest.trim() || query.q)], model)) as [Float32Array];
    } catch (error) {
      return this.byWords(principal, query, meaningOff(error));
    }

    const result = await inHousehold(this.prisma, principal, async (tx) => {
      const typed = await this.correct(tx, orgId, terms(facts.rest));
      const code = compactCode(facts.rest);
      const [near] = await this.vectors.near(tx, orgId, model, [vector], NEAR_MOST);
      const ids = near!.map((each) => each.entryId);
      const narrow = { ...query, page: 1, pageSize: EVERY };
      const none: Facts = { understood: [], rest: '' };
      const filtered = facts.understood.length > 0;
      const byFacts = typed.length || filtered ? await this.find(tx, orgId, narrow, facts, typed, code) : { rows: [] as Hit[] };
      const nearFacts = ids.length ? await this.find(tx, orgId, narrow, facts, [], '', ids) : { rows: [] as Hit[] };
      // What fits the words or the meaning but not the facts.
      const loose = filtered && typed.length ? (await this.find(tx, orgId, narrow, none, typed, code)).rows : [];
      const looseNear = filtered && ids.length ? (await this.find(tx, orgId, narrow, none, [], '', ids)).rows : [];

      const hits = new Map<string, Hit>();
      for (const hit of [...looseNear, ...loose, ...nearFacts.rows, ...byFacts.rows]) hits.set(hit.entry_id, { ...hits.get(hit.entry_id), ...hit });
      const held = new Set([...byFacts.rows, ...nearFacts.rows].map((hit) => hit.entry_id));
      const inOrder = (rows: readonly Hit[]) => {
        const passing = new Set(rows.map((hit) => hit.entry_id));
        return ids.filter((id) => passing.has(id));
      };
      // Facts with no word left are an answer by themselves: all they hold, and all that is near.
      const factsAlone = filtered && !typed.length;
      const close = new Set(near!.filter((each) => factsAlone || each.score >= SIMILARITY_BEST).map((each) => each.entryId));
      const name = normalize(facts.rest).trim();
      const { best, related } = merge({
        pinned: byFacts.rows.filter((hit) => hit.coded || (name !== '' && normalize(hit.name) === name)).map((hit) => hit.entry_id),
        words: byFacts.rows.filter((hit) => factsAlone || (hit.exact && typed.length > 0)).map((hit) => hit.entry_id),
        partial: byFacts.rows.filter((hit) => !hit.exact && typed.length > 0).map((hit) => hit.entry_id),
        near: inOrder(nearFacts.rows).filter((id) => close.has(id)),
        weak: inOrder(nearFacts.rows).filter((id) => !close.has(id)),
        otherWords: loose.filter((hit) => !held.has(hit.entry_id)).map((hit) => hit.entry_id),
        otherNear: inOrder(looseNear).filter((id) => !held.has(id)),
      });

      const order = [...best, ...related];
      const shown = order.slice((page - 1) * pageSize, page * pageSize);
      const exact = new Set(best);
      const parts = new Map(near!.map((each) => [each.entryId, each.part]));
      const items = await this.results(
        tx,
        shown.map((id) => hits.get(id)!),
        typed.flatMap((term) => term.looked),
        (hit) => (exact.has(hit.entry_id) ? 'exact' : 'related'),
        facts,
        parts,
      );
      const total = order.length;
      const waiting = (await this.vectors.waiting(tx, orgId, 1)).length > 0;
      return { items, total, exactTotal: best.length, page, pageSize, totalPages: Math.ceil(total / pageSize), understood: facts.understood, wanted, meaning: 'used' as Meaning | null, waiting };
    });
    // The model answered, so AI is on: what has no vector yet gets one.
    const { waiting, ...answer } = result;
    if (waiting) await enqueueEmbed(this.jobs, orgId, userId);
    return answer;
  }

  /** What a sentence asks for; null when the small model cannot say. */
  private async understand(userId: string, orgId: string, q: string): Promise<Parsed | null> {
    return this.ai
      .ask(userId, orgId, SEARCH_PARSE_FEATURE_ID, { schema: parseSchema, schemaName: PARSE_SCHEMA_NAME, instructions: PARSE_INSTRUCTIONS, input: q, reasoning: { effort: 'low' } }, { cache: true, timeoutMs: 4_000 })
      .catch(() => null);
  }

  /** The rows of these hits, each with why it was found. */
  async results(
    tx: Prisma.TransactionClient,
    hits: readonly Hit[],
    looked: readonly string[],
    tier: (hit: Hit) => SearchResult['tier'],
    facts?: Facts,
    parts?: ReadonlyMap<string, Part>,
  ): Promise<SearchResult[]> {
    const rows = await this.inventory.rows(tx, [...hits]);
    const bought = facts?.acquired ? await this.acquired(tx, hits, facts.acquired) : new Map<string, string>();
    return rows.map((row, at) => {
      const hit = hits[at]!;
      const matched = matchedOn(hit.fields, looked);
      const part = parts?.get(hit.entry_id);
      const day = bought.get(hit.asset_id ?? hit.product_id);
      return {
        productId: row.productId,
        assetId: row.assetId,
        name: row.name,
        category: row.category,
        totalQuantity: row.totalQuantity,
        unit: row.unit,
        places: row.places,
        unplacedQuantity: row.unplacedQuantity,
        matchedOn: matched,
        tier: tier(hit),
        reasons: reasons(hit.fields, matched, part, day),
      };
    });
  }

  /** When each was got, within the asked time, as "Dec 12". */
  private async acquired(tx: Prisma.TransactionClient, hits: readonly Hit[], { from, before }: NonNullable<Facts['acquired']>) {
    const during = { gte: new Date(`${from}T00:00:00Z`), lt: new Date(`${before}T00:00:00Z`) };
    const lots = await tx.stockLot.findMany({ where: { productId: { in: hits.map((hit) => hit.product_id) }, acquiredOn: during }, select: { productId: true, acquiredOn: true } });
    const assets = await tx.asset.findMany({ where: { id: { in: hits.flatMap((hit) => hit.asset_id ?? []) }, acquiredOn: during }, select: { id: true, acquiredOn: true } });
    const day = (date: Date) => date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
    const bought = await tx.purchaseLine.findMany({
      where: { purchase: { purchasedOn: during }, OR: [{ lot: { productId: { in: hits.map((hit) => hit.product_id) } } }, { assetId: { in: hits.flatMap((hit) => hit.asset_id ?? []) } }] },
      select: { assetId: true, lot: { select: { productId: true } }, purchase: { select: { purchasedOn: true } } },
    });
    return new Map([...bought.map((line) => [line.assetId ?? line.lot!.productId, day(line.purchase.purchasedOn!)] as const), ...lots.map((lot) => [lot.productId, day(lot.acquiredOn!)] as const), ...assets.map((asset) => [asset.id, day(asset.acquiredOn!)] as const)]);
  }

  /** Queues the household's index to be made again. */
  async rebuild(principal: Principal): Promise<void> {
    await inHousehold(this.prisma, principal, async (_tx, orgId) => orgId).then((orgId) => this.enqueue(SEARCH_REBUILD_JOB, orgId, principal.userId));
  }

  /** What changed since the last search is found by this one. */
  async refresh(principal: Principal): Promise<void> {
    const [orgId, written] = await inHousehold(this.prisma, principal, async (tx, org) => [org, await this.index.refresh(tx, org, REFRESH_NOW)] as const);
    // New and edited items get their vectors without waiting for a search by meaning.
    if (written > 0 && (await this.ai.canEmbed(principal.userId, orgId))) await enqueueEmbed(this.jobs, orgId, principal.userId);
    if (written === REFRESH_NOW) await this.enqueue(SEARCH_REINDEX_JOB, orgId, principal.userId);
  }

  private async enqueue(type: string, orgId: string, userId: string): Promise<void> {
    await this.jobs.enqueue({ type, reason: 'rerun', subjectType: 'search_index', subjectId: orgId, payload: { orgId, userId }, orgId });
  }

  private async sellerNames(tx: Prisma.TransactionClient): Promise<string[]> {
    const rows = await tx.purchase.findMany({ where: { seller: { not: null } }, select: { seller: true }, distinct: ['seller'] });
    return rows.map((row) => row.seller!);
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
  async correct(tx: Prisma.TransactionClient, orgId: string, typed: string[]): Promise<Term[]> {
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
  async find(
    tx: Prisma.TransactionClient,
    orgId: string,
    {
      category,
      propertyId,
      placeId,
      page,
      pageSize,
      archived = false,
    }: Pick<SearchQuery, 'category' | 'propertyId' | 'placeId' | 'page' | 'pageSize'> & { archived?: boolean },
    facts: Facts,
    wanted: Term[],
    code: string,
    /** Only these entries; they are what is looked for, whatever their words. */
    only?: readonly string[],
  ): Promise<{ rows: Hit[]; total: number; exactTotal: number }> {
    const filters = [Prisma.sql`t.archived = ${archived}`];
    if (only) filters.push(Prisma.sql`e.id = ANY(${[...only]}::uuid[])`);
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
    // On a purchase of one of the row's things (`condition` is about `pu`).
    const boughtThat = (condition: Prisma.Sql) => Prisma.sql`EXISTS (
      SELECT 1 FROM purchase_lines pl
      JOIN purchases pu ON pu.org_id = pl.org_id AND pu.id = pl.purchase_id
      LEFT JOIN stock_lots sl ON sl.org_id = pl.org_id AND sl.id = pl.lot_id
      WHERE pl.org_id = ${orgId}::uuid AND ${condition}
        AND (pl.asset_id = t.asset_id OR (t.asset_id IS NULL AND sl.product_id = t.product_id)))`;
    if (facts.sellers) filters.push(boughtThat(Prisma.sql`pu.seller = ANY(${facts.sellers}::text[])`));
    if (facts.acquired) {
      const { from, before } = facts.acquired;
      const during = (column: Prisma.Sql) => Prisma.sql`${column} >= ${from}::date AND ${column} < ${before}::date`;
      filters.push(Prisma.sql`(
        (t.asset_id IS NULL AND EXISTS (SELECT 1 FROM stock_lots l WHERE l.org_id = ${orgId}::uuid AND l.product_id = t.product_id AND ${during(Prisma.sql`l.acquired_on`)}))
        OR EXISTS (SELECT 1 FROM assets a WHERE a.org_id = ${orgId}::uuid AND a.id = t.asset_id AND ${during(Prisma.sql`a.acquired_on`)})
        OR ${boughtThat(during(Prisma.sql`pu.purchased_on`))})`);
    }
    const queries = wanted.map(tsquery);
    const typed = wanted.map((term) => term.typed);
    const nearly = wanted.filter((term) => term.close).map((term) => term.typed);
    const looked = wanted.flatMap((term) => term.looked);

    // A household written a moment ago is not analyzed yet: the planner takes it for one row and joins
    // row by row (seconds for 5,000 items). Every join below is an equality, so hashing always works;
    // JIT is off because the penalty the planner adds would otherwise have it compile the query.
    await tx.$executeRaw`SELECT set_config('enable_nestloop', 'off', true), set_config('jit', 'off', true)`;
    const found = await tx.$queryRaw<(Omit<Hit, 'product_id'> & { product_id: string | null; total: number })[]>`
      ${thingsCte(orgId, inside)},
      -- Built once, not once per item. The English form also finds "battery" for "batteries".
      wanted AS MATERIALIZED (
        SELECT to_tsquery('simple', q.query) || plainto_tsquery('english', q.typed) AS query,
               CASE WHEN q.typed = ANY(${nearly}::text[]) THEN q.typed END AS nearly
        FROM unnest(${queries}::text[], ${typed}::text[]) AS q(query, typed)
      ),
      scored AS (
        SELECT t.*, e.id AS entry_id, e.fields, coalesce(${code} <> '' AND ${code} = ANY(e.codes), false) AS coded,
               (SELECT count(*) FROM wanted w WHERE e.tsv @@ w.query OR w.nearly <% e.title)::int AS hits,
               (SELECT count(*) FROM unnest(${looked}::text[]) AS l(word) WHERE strpos(e.title, l.word) > 0)::int AS in_title
        FROM things t
        JOIN search_entries e
          ON e.org_id = ${orgId}::uuid AND coalesce(e.asset_id, e.product_id) = coalesce(t.asset_id, t.product_id)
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
             paged.next_expiry::text AS next_expiry, paged.last_confirmed_at, paged.fields, paged.exact, paged.entry_id, paged.coded
      FROM (SELECT count(*)::int AS total, count(*) FILTER (WHERE exact)::int AS exact_total FROM matched) AS counted
      LEFT JOIN paged ON true
      ORDER BY paged.position`;
    await tx.$executeRaw`SELECT set_config('enable_nestloop', 'on', true)`;
    return {
      rows: found.filter((row): row is typeof row & { product_id: string } => row.product_id !== null),
      total: found[0]?.total ?? 0,
      exactTotal: found[0]?.exact_total ?? 0,
    };
  }
}

/** A fact the small model saw that the rules did not: only filters the rules can read. */
export function addFilters(facts: Facts, { filters }: Pick<Parsed, 'filters'>, q: string, places: readonly NamedPlace[]): void {
  for (const { phrase, from } of filters) {
    // The words it came from are the person's, so that removing the filter removes them.
    if (!from || !q.includes(from)) continue;
    const read = readFacts(phrase, places);
    for (const key of ['places', 'quantity', 'acquired'] as const) {
      if (!read[key] || facts[key]) continue;
      Object.assign(facts, { [key]: read[key] });
      const kinds = { places: ['place', 'property'], quantity: ['quantity'], acquired: ['date'] }[key];
      facts.understood.push(...read.understood.filter((each) => kinds.includes(each.kind)).map((each) => ({ ...each, text: from })));
      facts.rest = facts.rest.replace(from, ' ');
    }
  }
}

const sentence = (value: string) => value.charAt(0).toUpperCase() + value.slice(1, 70);
const PART_LABELS: Record<Part, readonly string[]> = { what: ['Description', 'Also called'], use: ['Used for'], looks: ['Looks', 'Label text'] };

/** Words of the item: what it was near in meaning, else the fields its words were found in; and when it was bought. */
function reasons(fields: readonly EntryField[], matched: readonly EntryField[], part: Part | undefined, bought: string | undefined): string[] {
  const near = part && fields.find((field) => PART_LABELS[part].includes(field.label));
  const traits = near ? [near] : matched.filter((field) => field.label !== 'Name' && field.label !== 'Place').slice(0, 2);
  return [...traits.map((field) => sentence(field.value)), ...(bought ? [`Bought ${bought}`] : [])];
}
