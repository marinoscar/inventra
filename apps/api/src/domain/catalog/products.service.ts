import { Injectable } from '@nestjs/common';
import type { Attributes } from '@app/shared';
import type { Principal } from '@marinoscar/platform-api/core';
import { Prisma } from '@prisma/client';

import { PrismaService } from '../../prisma/prisma.service';
import { AssetsService } from './assets.service';
import { catalogConflict, productNotFound } from './catalog.errors';
import { productAttributes, readAttributes } from './categories';
import { inHousehold, lockProduct, nextStamp } from './catalog.scope';
import { FactsService, suggesting, type FactWrite } from './facts.service';
import type { FactSource } from './facts.rules';
import { given, written } from './fields';
import { HoldingsRegistry } from './holdings';
import type { CreateProductInput, ListProductsQueryDto, UpdateProductInput } from './products.schemas';

const SELECT = {
  id: true,
  name: true,
  description: true,
  looks: true,
  usedFor: true,
  alsoCalled: true,
  labelText: true,
  brand: true,
  model: true,
  categoryId: true,
  categoryVersion: true,
  attributes: true,
  extraDetails: true,
  unit: true,
  keepAtLeast: true,
  archivedAt: true,
  createdAt: true,
  updatedAt: true,
  codes: { select: { kind: true, code: true }, orderBy: [{ kind: 'asc' }, { code: 'asc' }] },
} satisfies Prisma.ProductSelect;

type ProductRow = Prisma.ProductGetPayload<{ select: typeof SELECT }>;

/** A product as read: attributes of an older category version are upgraded in memory. */
function view({ keepAtLeast, ...product }: ProductRow) {
  const { categoryId, categoryVersion } = product;
  const category =
    categoryId === null ? {} : readAttributes(categoryId, categoryVersion ?? 1, product.attributes as Attributes);
  return { ...product, ...category, keepAtLeast: keepAtLeast === null ? null : keepAtLeast.toNumber() };
}

export type ProductView = ReturnType<typeof view>;

/** The plain fields a fact can be about; `attributes.<key>` is added per attribute. */
const FACT_FIELDS = [
  'name',
  'description',
  'looks',
  'usedFor',
  'alsoCalled',
  'labelText',
  'brand',
  'model',
  'categoryId',
  'unit',
  'keepAtLeast',
  'extraDetails',
  'codes',
] as const;

const attributeFields = (attributes: unknown) =>
  Object.fromEntries(Object.entries((attributes ?? {}) as Record<string, unknown>).map(([key, value]) => [`attributes.${key}`, value]));

/** The values facts compare, with empty lists counting as no value. */
function factValues(product: ProductView): Record<string, unknown> {
  const values: Record<string, unknown> = { ...product, ...attributeFields(product.attributes) };
  for (const field of ['alsoCalled', 'extraDetails', 'codes']) {
    if ((values[field] as unknown[] | null)?.length === 0) values[field] = null;
  }
  return values;
}

export interface ProductFacts {
  product: ProductView;
  facts: Array<{ field: string; source: string; sourceUrl: string | null }>;
}

export interface WebWrite {
  columns: { name?: string; brand?: string; model?: string; description?: string; categoryId?: string };
  attributes: Attributes | null;
  extraDetails: Array<{ label: string; value: string }> | null;
  urls: Map<string, string>;
}

/** What things are. A product has no quantity and no place. */
@Injectable()
export class ProductsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly facts: FactsService,
    private readonly assets: AssetsService,
    private readonly holdings: HoldingsRegistry,
  ) {}

  list(principal: Principal, query: Pick<ListProductsQueryDto, 'archived' | 'page' | 'pageSize'>) {
    const { archived, page, pageSize } = query;
    return inHousehold(this.prisma, principal, async (tx) => {
      const where: Prisma.ProductWhereInput = { archivedAt: archived ? { not: null } : null };
      const total = await tx.product.count({ where });
      const rows = await tx.product.findMany({
        where,
        select: SELECT,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      });
      return { items: rows.map(view), total, page, pageSize, totalPages: Math.ceil(total / pageSize) };
    });
  }

  /** One product with its lots, its assets and how each fact is known. */
  detail(principal: Principal, productId: string) {
    return inHousehold(this.prisma, principal, async (tx) => {
      const product = await this.find(tx, productId);
      const lots = await this.holdings.get().lots(tx, product.id);
      const assets = await this.assets.ofProduct(tx, product.id);
      const facts = await this.facts.list(
        tx,
        product.id,
        assets.map((asset) => asset.id),
        lots.map((lot) => lot.id),
      );
      const totalQuantity = (await this.holdings.get().stockLeft(tx, product.id)).toNumber();
      return { ...product, totalQuantity, lots, assets, facts };
    });
  }

  /** `suggested`: the fields nobody confirmed, such as an accepted proposal's untouched ones. */
  create(
    principal: Principal,
    input: CreateProductInput,
    tx?: Prisma.TransactionClient,
    { suggested, source = 'stated' }: { suggested?: ReadonlySet<string>; source?: 'stated' | 'read' } = {},
  ): Promise<ProductView> {
    return this.coded(() =>
      inHousehold(
        this.prisma,
        principal,
        async (own, orgId) => {
          const { codes = [], attributes: sent, categoryVersion: sentVersion, extraDetails, ...columns } = input;
          const category = productAttributes(columns.categoryId ?? null, sent, sentVersion ?? undefined);
          const { attributes } = category;
          await this.assertCodesFree(own, codes);
          const { id } = await own.product.create({
            data: { ...columns, ...category, orgId, createdByUserId: principal.userId, extraDetails },
            select: { id: true },
          });
          if (codes.length) await own.productCode.createMany({ data: codes.map((code) => ({ ...code, orgId, productId: id })) });
          const writes: FactWrite[] = [
            ...given(input, FACT_FIELDS),
            ...given(attributeFields(attributes), Object.keys(attributeFields(attributes))),
          ];
          await this.facts.record(own, { orgId, userId: principal.userId }, { productId: id }, suggesting(writes, suggested), source);
          return this.find(own, id);
        },
        tx,
      ),
    );
  }

  update(principal: Principal, productId: string, input: UpdateProductInput, outer?: Prisma.TransactionClient): Promise<ProductView> {
    return this.coded(() =>
      inHousehold(this.prisma, principal, async (tx, orgId) => {
        const before = await this.find(tx, productId);
        const { id } = before;
        const { updatedAt, codes, attributes, categoryVersion, extraDetails, ...columns } = input;
        // Only a change that touches the category fields is checked and rewritten;
        // without new attributes, the stored ones must fit the (new) category.
        const categorised = columns.categoryId !== undefined || attributes !== undefined || categoryVersion !== undefined;
        const category = categorised
          ? productAttributes(
              columns.categoryId === undefined ? before.categoryId : columns.categoryId,
              attributes ?? before.attributes,
              attributes === undefined ? undefined : (categoryVersion ?? undefined),
            )
          : {};
        const { count } = await tx.product.updateMany({
          where: { id, updatedAt: new Date(updatedAt) },
          data: { ...columns, ...category, extraDetails, updatedAt: nextStamp(before.updatedAt) },
        });
        if (count === 0) throw catalogConflict('RECORD_CHANGED');
        if (codes) {
          await this.assertCodesFree(tx, codes, id);
          await tx.productCode.deleteMany({ where: { productId: id } });
          if (codes.length) await tx.productCode.createMany({ data: codes.map((code) => ({ ...code, orgId, productId: id })) });
        }
        const after = await this.find(tx, id);
        const was = factValues(before);
        const is = factValues(after);
        const fields = new Set<string>([...FACT_FIELDS, ...Object.keys({ ...was, ...is }).filter((key) => key.startsWith('attributes.'))]);
        await this.facts.record(tx, { orgId, userId: principal.userId }, { productId: id }, written(was, is, [...fields]), 'stated');
        return after;
      }, outer),
    );
  }

  /**
   * Values a person accepted from the web: stored as `inferred` with the page
   * each came from. One that was stated, read or observed is never replaced.
   */
  addFromWeb(principal: Principal, productId: string, choose: (known: ProductFacts) => WebWrite, outer?: Prisma.TransactionClient): Promise<ProductView> {
    return this.fill(principal, productId, choose, undefined, outer);
  }

  /** Values a person accepted from somewhere else, each with its own source (from a file: `read` or `inferred`). */
  fill(
    principal: Principal,
    productId: string,
    choose: (known: ProductFacts) => WebWrite,
    sources: ReadonlyMap<string, FactSource> | undefined,
    outer?: Prisma.TransactionClient,
  ): Promise<ProductView> {
    return inHousehold(this.prisma, principal, async (tx, orgId) => {
      await lockProduct(tx, productId, 'update');
      const before = await this.find(tx, productId);
      const facts = await this.facts.list(tx, before.id, [], []);
      const { columns, attributes, extraDetails, urls } = choose({ product: before, facts });
      const category = attributes
        ? productAttributes(columns.categoryId ?? before.categoryId, { ...(before.attributes as Attributes), ...attributes }, undefined)
        : columns.categoryId
          ? productAttributes(columns.categoryId, before.attributes, undefined)
          : {};
      await tx.product.update({
        where: { id: before.id },
        data: { ...columns, ...category, extraDetails: extraDetails ?? undefined, updatedAt: nextStamp(before.updatedAt) },
      });
      const after = await this.find(tx, before.id);
      const was = factValues(before);
      const is = factValues(after);
      const by = { orgId, userId: principal.userId };
      const writes = written(was, is, [...urls.keys()].filter((field) => !field.startsWith('extra:')));
      await this.facts.record(tx, by, { productId: before.id }, sources ? writes.map((write) => ({ ...write, source: sources.get(write.field) })) : writes, 'inferred');
      if (!sources) await this.facts.link(tx, by, before.id, urls);
      return after;
    }, outer);
  }

  /** The facts' pages, set for what an accepted proposal created. */
  linkFromWeb(tx: Prisma.TransactionClient, by: { orgId: string; userId: string }, productId: string, urls: ReadonlyMap<string, string>) {
    return this.facts.link(tx, by, productId, urls);
  }

  /**
   * Archiving is refused while any amount is held, unless the caller says to keep
   * it (`keepStock`): the lots stay as they are and are hidden with the product.
   * Doing it twice keeps the first date.
   */
  setArchived(
    principal: Principal,
    productId: string,
    archived: boolean,
    { keepStock = false }: { keepStock?: boolean } = {},
    outer?: Prisma.TransactionClient,
  ): Promise<ProductView> {
    return inHousehold(this.prisma, principal, async (tx) => {
      await lockProduct(tx, productId, 'update');
      const product = await this.find(tx, productId);
      if (archived === Boolean(product.archivedAt)) return product;
      if (archived && !keepStock) {
        const left = await this.holdings.get().stockLeft(tx, product.id);
        if (left.greaterThan(0)) throw catalogConflict('PRODUCT_HAS_STOCK', { quantity: left.toNumber(), unit: product.unit });
      }
      await tx.product.update({
        where: { id: product.id },
        data: { archivedAt: archived ? new Date() : null, updatedAt: nextStamp(product.updatedAt) },
      });
      return this.find(tx, product.id);
    }, outer);
  }

  /** Every product that is not archived, for another context to match a thing against. */
  async matchCandidates(tx: Prisma.TransactionClient) {
    const rows = await tx.product.findMany({ where: { archivedAt: null }, select: SELECT, orderBy: { id: 'asc' } });
    return rows.map(view).map(({ id, name, alsoCalled, brand, model, categoryId, attributes, codes }) => ({
      id,
      name,
      alsoCalled,
      brand,
      model,
      categoryId,
      attributes: attributes as Attributes,
      codes: codes.map(({ code }) => code),
    }));
  }

  /** Whether any product was added or changed since then, for another context's cache-like checks. */
  async changedSince(tx: Prisma.TransactionClient, since: Date): Promise<boolean> {
    return (await tx.product.count({ where: { updatedAt: { gte: since } }, take: 1 })) > 0;
  }

  /** Id, name, category and archive state of these products, for another context's screens. */
  brief(tx: Prisma.TransactionClient, ids: readonly string[]) {
    return tx.product.findMany({ where: { id: { in: [...ids] } }, select: { id: true, name: true, categoryId: true, archivedAt: true } });
  }

  private async find(tx: Prisma.TransactionClient, id: string): Promise<ProductView> {
    const row = await tx.product.findUnique({ where: { id }, select: SELECT });
    if (!row) throw productNotFound();
    return view(row);
  }

  private async assertCodesFree(tx: Prisma.TransactionClient, codes: NonNullable<CreateProductInput['codes']>, ownId?: string) {
    if (codes.length === 0) return;
    const taken = await tx.productCode.count({
      where: { OR: codes.map(({ kind, code }) => ({ kind, code })), ...(ownId ? { productId: { not: ownId } } : {}) },
    });
    if (taken > 0) throw catalogConflict('PRODUCT_CODE_TAKEN');
  }

  /** Two writes of one code at once: the unique index refuses the second, with the same answer. */
  private async coded<R>(fn: () => Promise<R>): Promise<R> {
    try {
      return await fn();
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw catalogConflict('PRODUCT_CODE_TAKEN');
      }
      throw error;
    }
  }
}
