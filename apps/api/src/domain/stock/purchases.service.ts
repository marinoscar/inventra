import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import type { Principal } from '@marinoscar/platform-api/core';
import { Prisma } from '@prisma/client';

import { PrismaService } from '../../prisma/prisma.service';
import { AssetsService } from '../catalog/assets.service';
import { fromDate, inHousehold, toDate } from '../catalog/catalog.scope';
import { FactsService, type FactWrite } from '../catalog/facts.service';
import type { FactSource } from '../catalog/facts.rules';
import { given, written } from '../catalog/fields';
import { EvidenceService } from '../evidence/evidence.service';
import { ItemsService, type ItemCreated } from './items.service';
import type { AddLinesInput, CreatePurchaseInput, ListPurchasesQuery, PurchaseLineInput, UpdatePurchaseInput } from './purchases.schemas';
import { returnByOf, sellerKey, type ReturnByBasis } from './return-by';
import { lotNotFound, purchaseNotFound, stockError } from './stock.errors';

const SELECT = {
  id: true,
  seller: true,
  orderNumber: true,
  invoiceNumber: true,
  purchasedOn: true,
  currency: true,
  total: true,
  returnBy: true,
  createdAt: true,
  facts: { select: { field: true, source: true }, orderBy: { field: 'asc' } },
  lines: {
    select: {
      id: true,
      description: true,
      quantity: true,
      unitPrice: true,
      warrantyUntil: true,
      assetId: true,
      lotId: true,
      asset: { select: { name: true, productId: true, product: { select: { name: true } } } },
      lot: { select: { productId: true, product: { select: { name: true } } } },
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  },
} satisfies Prisma.PurchaseSelect;

type Row = Prisma.PurchaseGetPayload<{ select: typeof SELECT }>;

export interface PurchaseLineView {
  id: string;
  description: string | null;
  quantity: number | null;
  unitPrice: number | null;
  warrantyUntil: string | null;
  assetId: string | null;
  lotId: string | null;
  /** The product of the linked lot or asset. */
  productId: string | null;
  name: string | null;
}

export interface PurchaseView {
  id: string;
  seller: string | null;
  orderNumber: string | null;
  invoiceNumber: string | null;
  purchasedOn: string | null;
  currency: string | null;
  total: number | null;
  returnBy: string | null;
  returnByBasis: ReturnByBasis | null;
  /** The days a person set for this seller. */
  returnDays: number | null;
  createdAt: Date;
  lines: PurchaseLineView[];
  documents: Array<{ evidenceId: string; kind: string; title: string | null }>;
  facts: Array<{ field: string; source: string }>;
}

export interface PurchaseRecorded extends PurchaseView {
  /** What the lines with `item` added, in the order of those lines. */
  created: ItemCreated[];
}

/** How the values are known: read from a document, or said by a person (the default). */
export interface PurchaseOptions {
  source?: Extract<FactSource, 'stated' | 'read' | 'inferred'>;
}

const FACT_FIELDS = ['seller', 'orderNumber', 'invoiceNumber', 'purchasedOn', 'currency', 'total', 'returnBy'] as const;
/** Many new items may come with one purchase. */
const LIMITS = { maxWait: 10_000, timeout: 60_000 };

const values = (row: Row) => ({
  seller: row.seller,
  orderNumber: row.orderNumber,
  invoiceNumber: row.invoiceNumber,
  purchasedOn: fromDate(row.purchasedOn),
  currency: row.currency,
  total: row.total?.toNumber() ?? null,
  returnBy: fromDate(row.returnBy),
});

const lineData = (line: PurchaseLineInput) => ({
  description: line.description,
  quantity: line.quantity ?? line.item?.quantity ?? (line.item ? 1 : undefined),
  unitPrice: line.unitPrice,
  warrantyUntil: toDate(line.warrantyUntil),
});

/**
 * Where things came from. A purchase explains how stock arrived and never
 * changes a quantity itself: a line may add its item through `ItemsService` in
 * the same transaction. Every command takes an optional `tx`, so that another
 * context (reading an invoice, confirming a proposal) runs it inside its own.
 */
@Injectable()
export class PurchasesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly items: ItemsService,
    private readonly assets: AssetsService,
    private readonly facts: FactsService,
    /** Absent without the storage slice: purchases then have no documents. */
    @Optional() private readonly evidence?: EvidenceService,
  ) {}

  /** The purchase, its lines (and the items they add) and its documents: all of them or none. */
  record(principal: Principal, input: CreatePurchaseInput, outer?: Prisma.TransactionClient, { source = 'stated' }: PurchaseOptions = {}): Promise<PurchaseRecorded> {
    const { lines = [], evidenceIds = [], returnDays, ...header } = input;
    return this.once(principal, header, outer, () =>
      inHousehold(
        this.prisma,
        principal,
        async (tx, orgId) => {
          await this.refuseDuplicate(tx, header.seller, header.orderNumber);
          const { id } = await tx.purchase.create({
            data: {
              ...header,
              purchasedOn: toDate(header.purchasedOn),
              returnBy: toDate(header.returnBy),
              orgId,
              createdByUserId: principal.userId,
            },
            select: { id: true },
          });
          await this.facts.record(tx, { orgId, userId: principal.userId }, { purchaseId: id }, given(header, FACT_FIELDS), source);
          if (returnDays !== undefined) await this.setReturnDays(tx, orgId, header.seller, returnDays);
          const created = await this.attach(principal, tx, orgId, id, header.purchasedOn, lines, evidenceIds);
          return { ...(await this.view(tx, id)), created };
        },
        outer,
        LIMITS,
      ),
    );
  }

  /** More lines and documents for a purchase that is here, such as the one a 409 named. */
  addLines(principal: Principal, purchaseId: string, { lines = [], evidenceIds = [] }: AddLinesInput, outer?: Prisma.TransactionClient): Promise<PurchaseRecorded> {
    return inHousehold(
      this.prisma,
      principal,
      async (tx, orgId) => {
        const row = await this.find(tx, purchaseId);
        const created = await this.attach(principal, tx, orgId, row.id, fromDate(row.purchasedOn), lines, evidenceIds);
        return { ...(await this.view(tx, row.id)), created };
      },
      outer,
      LIMITS,
    );
  }

  update(principal: Principal, purchaseId: string, input: UpdatePurchaseInput, outer?: Prisma.TransactionClient, { source = 'stated' }: PurchaseOptions = {}): Promise<PurchaseView> {
    const { returnDays, lines = [], ...patch } = input;
    return this.once(principal, patch, outer, () =>
      inHousehold(
        this.prisma,
        principal,
        async (tx, orgId) => {
          const before = await this.find(tx, purchaseId);
          const after = { ...values(before), ...Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined)) };
          if (!after.seller && !after.purchasedOn && !after.orderNumber && !after.invoiceNumber) throw stockError('PURCHASE_NEEDS_IDENTITY');
          await this.refuseDuplicate(tx, after.seller, after.orderNumber, before.id);
          await tx.purchase.update({
            where: { id: before.id },
            data: { ...patch, purchasedOn: toDate(patch.purchasedOn), returnBy: toDate(patch.returnBy) },
          });
          const sent = FACT_FIELDS.filter((field) => patch[field] !== undefined);
          const writes: FactWrite[] = written(values(before), after, sent);
          await this.facts.record(tx, { orgId, userId: principal.userId }, { purchaseId: before.id }, writes, source);
          if (returnDays !== undefined) await this.setReturnDays(tx, orgId, after.seller, returnDays);
          for (const { id, warrantyUntil, ...line } of lines) {
            const { count } = await tx.purchaseLine.updateMany({ where: { id, purchaseId: before.id }, data: { ...line, warrantyUntil: toDate(warrantyUntil) } });
            if (count === 0) throw purchaseNotFound();
          }
          return this.view(tx, before.id);
        },
        outer,
      ),
    );
  }

  /** Takes lines off again (the undo of what added them); the items stay. */
  async removeLines(principal: Principal, purchaseId: string, lineIds: readonly string[], outer?: Prisma.TransactionClient): Promise<void> {
    await inHousehold(this.prisma, principal, (tx) => tx.purchaseLine.deleteMany({ where: { id: { in: [...lineIds] }, purchaseId } }), outer);
  }

  /**
   * The purchase a document is already recorded as: the same seller with the same
   * order or invoice number, or one the same file supports. With its lines' words.
   */
  async findRecorded(
    tx: Prisma.TransactionClient,
    { seller, orderNumber, invoiceNumber, evidenceIds }: { seller?: string | null; orderNumber?: string | null; invoiceNumber?: string | null; evidenceIds: readonly string[] },
  ): Promise<{ purchaseId: string; descriptions: string[] } | null> {
    let id = await this.findOrder(tx, seller, orderNumber);
    if (!id && seller && invoiceNumber) {
      const rows = await tx.purchase.findMany({ where: { invoiceNumber: { equals: invoiceNumber, mode: 'insensitive' } }, select: { id: true, seller: true } });
      id = rows.find((row) => row.seller && sellerKey(row.seller) === sellerKey(seller))?.id ?? null;
    }
    if (!id && evidenceIds.length) id = (await this.evidence?.purchaseShownBy(tx, evidenceIds)) ?? null;
    if (!id) return null;
    const lines = await tx.purchaseLine.findMany({ where: { purchaseId: id }, select: { description: true } });
    return { purchaseId: id, descriptions: lines.flatMap((line) => line.description ?? []) };
  }

  /** The record goes; the items stay, and so do the files. */
  remove(principal: Principal, purchaseId: string, outer?: Prisma.TransactionClient): Promise<void> {
    return inHousehold(
      this.prisma,
      principal,
      async (tx) => {
        const { count } = await tx.purchase.deleteMany({ where: { id: purchaseId } });
        if (count === 0) throw purchaseNotFound();
      },
      outer,
    );
  }

  get(principal: Principal, purchaseId: string): Promise<PurchaseView> {
    return inHousehold(this.prisma, principal, (tx) => this.view(tx, purchaseId));
  }

  async list(principal: Principal, { seller, from, to, productId, assetId, page, pageSize }: ListPurchasesQuery) {
    const where: Prisma.PurchaseWhereInput = {
      ...(seller ? { seller: { equals: seller, mode: 'insensitive' } } : {}),
      ...(from || to ? { purchasedOn: { gte: toDate(from) ?? undefined, lte: toDate(to) ?? undefined } } : {}),
      ...(assetId ? { lines: { some: { assetId } } } : {}),
      ...(productId ? { AND: { lines: { some: { OR: [{ lot: { productId } }, { asset: { productId } }] } } } } : {}),
    };
    return inHousehold(this.prisma, principal, async (tx) => {
      const rows = await tx.purchase.findMany({
        where,
        select: SELECT,
        orderBy: [{ purchasedOn: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      });
      const total = await tx.purchase.count({ where });
      return { items: await this.views(tx, rows), total, page, pageSize, totalPages: Math.ceil(total / pageSize) };
    });
  }

  /** Who the household has bought from, for the filter and the form. */
  sellers(principal: Principal): Promise<{ items: Array<{ name: string; returnDays: number | null }> }> {
    return inHousehold(this.prisma, principal, async (tx) => {
      const rows = await tx.purchase.findMany({ where: { seller: { not: null } }, select: { seller: true }, distinct: ['seller'], orderBy: { seller: 'asc' } });
      const names = new Map(rows.map((row) => [sellerKey(row.seller!), row.seller!]));
      const windows = await this.windows(tx, [...names.keys()]);
      return { items: [...names].map(([key, name]) => ({ name, returnDays: windows.get(key) ?? null })) };
    });
  }

  /** Lines with their items, then the documents, in the caller's transaction. */
  private async attach(
    principal: Principal,
    tx: Prisma.TransactionClient,
    orgId: string,
    purchaseId: string,
    purchasedOn: string | null | undefined,
    lines: PurchaseLineInput[],
    evidenceIds: string[],
  ): Promise<ItemCreated[]> {
    const created: ItemCreated[] = [];
    // One at a time: creation times are the order of the lines.
    let at = Date.now();
    for (const line of lines) {
      let { lotId, assetId } = line;
      if (line.item) {
        const item = { ...line.item, acquiredOn: line.item.acquiredOn ?? purchasedOn ?? undefined };
        const made = await this.items.create(principal, item, tx);
        created.push(made);
        lotId = made.lotId ?? undefined;
        assetId = made.assetId ?? undefined;
      } else {
        // Another household's record answers the same as a missing one.
        if (lotId && !(await tx.stockLot.findUnique({ where: { id: lotId }, select: { id: true } }))) throw lotNotFound();
        if (assetId) await this.assets.find(tx, assetId);
      }
      await tx.purchaseLine.create({ data: { ...lineData(line), orgId, purchaseId, lotId, assetId, createdAt: new Date(at++) } });
    }
    if (evidenceIds.length && !this.evidence) throw new BadRequestException('Files are not available here');
    for (const evidenceId of evidenceIds) await this.evidence!.addLink(principal, evidenceId, { purchaseId }, tx);
    return created;
  }

  private async refuseDuplicate(tx: Prisma.TransactionClient, seller?: string | null, orderNumber?: string | null, self?: string): Promise<void> {
    const found = await this.findOrder(tx, seller, orderNumber, self);
    if (found) throw stockError('PURCHASE_EXISTS', { purchaseId: found });
  }

  private async findOrder(tx: Prisma.TransactionClient, seller?: string | null, orderNumber?: string | null, self?: string): Promise<string | null> {
    if (!seller || !orderNumber) return null;
    const rows = await tx.purchase.findMany({
      where: { orderNumber: { equals: orderNumber, mode: 'insensitive' }, ...(self ? { id: { not: self } } : {}) },
      select: { id: true, seller: true, orderNumber: true },
    });
    // `insensitive` is a pattern match: compare the values themselves.
    const same = rows.find((row) => row.seller && sellerKey(row.seller) === sellerKey(seller) && row.orderNumber!.toLowerCase() === orderNumber.toLowerCase());
    return same?.id ?? null;
  }

  /** Two commands recording the same order at once: the index refuses the second, which answers as if it came later. */
  private async once<T>(principal: Principal, of: { seller?: string | null; orderNumber?: string | null }, outer: Prisma.TransactionClient | undefined, run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      if (outer || !(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') throw error;
      const found = await inHousehold(this.prisma, principal, (tx) => this.findOrder(tx, of.seller, of.orderNumber));
      if (found) throw stockError('PURCHASE_EXISTS', { purchaseId: found });
      throw error;
    }
  }

  private async setReturnDays(tx: Prisma.TransactionClient, orgId: string, seller: string | null | undefined, days: number | null): Promise<void> {
    if (!seller) {
      if (days === null) return;
      throw stockError('RETURN_DAYS_NEED_SELLER');
    }
    const key = sellerKey(seller);
    if (days === null) await tx.sellerReturnWindow.deleteMany({ where: { sellerKey: key } });
    else await tx.sellerReturnWindow.upsert({ where: { orgId_sellerKey: { orgId, sellerKey: key } }, create: { orgId, sellerKey: key, days }, update: { days } });
  }

  private async windows(tx: Prisma.TransactionClient, keys: string[]): Promise<Map<string, number>> {
    const rows = await tx.sellerReturnWindow.findMany({ where: { sellerKey: { in: keys } }, select: { sellerKey: true, days: true } });
    return new Map(rows.map((row) => [row.sellerKey, row.days]));
  }

  private async find(tx: Prisma.TransactionClient, id: string): Promise<Row> {
    const row = await tx.purchase.findUnique({ where: { id }, select: SELECT });
    if (!row) throw purchaseNotFound();
    return row;
  }

  /** One purchase in the caller's transaction; 404 for another household's. */
  async view(tx: Prisma.TransactionClient, id: string): Promise<PurchaseView> {
    return (await this.views(tx, [await this.find(tx, id)]))[0]!;
  }

  private async views(tx: Prisma.TransactionClient, rows: Row[]): Promise<PurchaseView[]> {
    const windows = await this.windows(tx, rows.flatMap((row) => (row.seller ? [sellerKey(row.seller)] : [])));
    const documents = (await this.evidence?.filesForPurchases(tx, rows.map((row) => row.id))) ?? [];
    return rows.map((row) => {
      const known = values(row);
      const returnDays = row.seller ? (windows.get(sellerKey(row.seller)) ?? null) : null;
      const returnBySource = row.facts.find((fact) => fact.field === 'returnBy')?.source;
      return {
        id: row.id,
        ...known,
        ...returnByOf({ ...known, returnBySource }, returnDays),
        returnDays: returnDays,
        createdAt: row.createdAt,
        lines: row.lines.map(({ asset, lot, ...line }) => ({
          ...line,
          quantity: line.quantity?.toNumber() ?? null,
          unitPrice: line.unitPrice?.toNumber() ?? null,
          warrantyUntil: fromDate(line.warrantyUntil),
          productId: asset?.productId ?? lot?.productId ?? null,
          name: asset ? (asset.name ?? asset.product.name) : (lot?.product.name ?? null),
        })),
        documents: documents.filter((file) => file.purchaseId === row.id).map(({ purchaseId: _, ...file }) => file),
        facts: row.facts,
      };
    });
  }
}
