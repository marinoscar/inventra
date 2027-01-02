import { Injectable, NotFoundException, Optional } from '@nestjs/common';
import type { Principal } from '@marinoscar/platform-api/core';
import { JobsService } from '@marinoscar/platform-api/jobs';
import type { Prisma } from '@prisma/client';

import { PrismaService } from '../../prisma/prisma.service';
import { AssetsService } from '../catalog/assets.service';
import { inHousehold, lockProduct } from '../catalog/catalog.scope';
import { missingOf } from '../catalog/completeness';
import { nextSource, type FactSource } from '../catalog/facts.rules';
import { ProductsService } from '../catalog/products.service';
import { EvidenceService } from '../evidence/evidence.service';
import { PurchasesService } from '../stock/purchases.service';
import { CAPTURE_COMPLETE_JOB } from './capture.job-types';
import { CapturesService } from './captures.service';
import { createCaptureSchema } from './capture.schemas';
import { fitted, offer, type Known, type Offered } from './completion.map';
import type { CompletionResult } from './completion.schema';

type Tx = Prisma.TransactionClient;
type Row = Prisma.ItemCompletionGetPayload<object>;
/** A job that was lost is said to have failed after this long. */
const LOST_MS = 15 * 60_000;
const completionNotFound = () => new NotFoundException('Not found');
const isoDay = (value: Date | null) => value?.toISOString().slice(0, 10) ?? null;

/** Everything about one item that a file may add to, and what accepting would write. */
async function itemOf(tx: Tx, productId: string, assetId: string | null) {
  const product = await tx.product.findUnique({
    where: { id: productId },
    include: {
      assets: { where: { archivedAt: null }, orderBy: { createdAt: 'asc' } },
      lots: { orderBy: { createdAt: 'asc' } },
    },
  });
  if (!product) throw new NotFoundException('Product not found');
  // The thing asked about; without one, the only one there is.
  const asset = assetId ? product.assets.find((each) => each.id === assetId) : product.assets.length === 1 ? product.assets[0] : undefined;
  if (assetId && !asset) throw new NotFoundException('Asset not found');
  const lot = asset ? undefined : product.lots[0];
  const line = await tx.purchaseLine.findFirst({
    where: asset ? { assetId: asset.id } : { lot: { productId } },
    include: { purchase: true },
    orderBy: { createdAt: 'desc' },
  });
  return { product, asset, lot, line };
}
type Item = Awaited<ReturnType<typeof itemOf>>;

/** What is recorded now, by the key a file's value would go to. */
async function knownOf(tx: Tx, { product, asset, line }: Item): Promise<Map<string, Known>> {
  const facts = await tx.fact.findMany({
    where: { OR: [{ productId: product.id }, ...(asset ? [{ assetId: asset.id }] : []), ...(line ? [{ purchaseId: line.purchaseId }] : [])] },
    select: { field: true, source: true, purchaseId: true },
  });
  const source = (field: string, purchase = false) => facts.find((fact) => fact.field === field && Boolean(fact.purchaseId) === purchase)?.source as FactSource | undefined;
  const known = new Map<string, Known>();
  const put = (key: string, value: Known['value'] | undefined, from?: FactSource) => {
    if (value !== undefined && value !== null && value !== '') known.set(key, { value, source: from });
  };
  for (const field of ['brand', 'model', 'description'] as const) put(field, product[field], source(field));
  for (const [key, value] of Object.entries(product.attributes as Record<string, string>)) put(`attributes.${key}`, value, source(`attributes.${key}`));
  for (const { label, value } of product.extraDetails as Array<{ label: string; value: string }>) put(`extra:${label}`, value, source('extraDetails'));
  put('serialNumber', asset?.serialNumber, source('serialNumber'));
  if (line) {
    const { purchase } = line;
    for (const field of ['seller', 'orderNumber', 'invoiceNumber', 'currency'] as const) put(`purchase.${field}`, purchase[field], source(field, true));
    put('purchase.total', purchase.total?.toNumber(), source('total', true));
    put('purchase.purchasedOn', isoDay(purchase.purchasedOn), source('purchasedOn', true));
    put('purchase.returnBy', isoDay(purchase.returnBy), source('returnBy', true));
    put('line.unitPrice', line.unitPrice?.toNumber(), 'stated');
    put('line.warrantyUntil', isoDay(line.warrantyUntil), 'stated');
  }
  return known;
}

/**
 * A file added to an item that is there: kept with it at once, read by
 * `capture.complete`, and offered to a person. Nothing is filled in without them.
 */
@Injectable()
export class CompletionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly products: ProductsService,
    private readonly assets: AssetsService,
    private readonly evidence: EvidenceService,
    private readonly purchases: PurchasesService,
    private readonly captures: CapturesService,
    private readonly jobs: JobsService,
  ) {}

  /** Keeps the files with the item and asks for them to be read. The same files twice read once. */
  async add(principal: Principal, productId: string, { evidenceIds, assetId }: { evidenceIds: string[]; assetId?: string }) {
    await inHousehold(this.prisma, principal, async (tx, orgId) => {
      await lockProduct(tx, productId, 'update');
      const { asset } = await itemOf(tx, productId, assetId ?? null);
      const ids = [...new Set(evidenceIds)];
      for (const id of ids) await this.evidence.linkOnce(principal, id, assetId ? { assetId } : { productId }, tx);
      const earlier = await tx.itemCompletion.findMany({ where: { productId, status: { not: 'failed' } }, select: { evidenceIds: true } });
      const read = new Set(earlier.flatMap((row) => row.evidenceIds));
      const fresh = ids.filter((id) => !read.has(id));
      if (!fresh.length) return;
      const { id } = await tx.itemCompletion.create({
        data: { orgId, userId: principal.userId, productId, assetId: asset?.id ?? null, evidenceIds: fresh },
        select: { id: true },
      });
      await this.jobs.enqueueWithin(tx, {
        type: CAPTURE_COMPLETE_JOB,
        reason: 'upload',
        subjectType: 'item_completion',
        subjectId: id,
        payload: { orgId, completionId: id },
        orgId,
      });
    });
    return this.ofItem(principal, productId, assetId);
  }

  /** What is still missing, and the newest files waiting for the person. */
  ofItem(principal: Principal, productId: string, assetId?: string) {
    return inHousehold(this.prisma, principal, async (tx) => {
      const item = await itemOf(tx, productId, assetId ?? null);
      const row = await tx.itemCompletion.findFirst({
        where: { productId, status: { not: 'closed' }, ...(assetId ? { assetId } : {}) },
        orderBy: { createdAt: 'desc' },
      });
      return { missing: await this.missing(tx, item), completion: row ? await this.view(tx, item, row) : null };
    });
  }

  /** The details ticked (or typed over) are written, and "keep what is there" is remembered. */
  async accept(principal: Principal, id: string, { fields, keep, edits }: { fields: string[]; keep: string[]; edits: Record<string, string> }) {
    const row = await inHousehold(this.prisma, principal, async (tx) => {
      const seen = await tx.itemCompletion.findFirst({ where: { id }, select: { productId: true } });
      if (!seen) throw completionNotFound();
      // One at a time per item, so that two presses write once.
      await lockProduct(tx, seen.productId, 'update');
      const found = await tx.itemCompletion.findUniqueOrThrow({ where: { id } });
      if (found.status !== 'done') return found;
      const item = await itemOf(tx, found.productId, found.assetId);
      const { offered, categoryId, known } = await this.offered(tx, item, found);
      const chosen: Offered[] = [];
      for (const key of fields) {
        const each = offered.get(key);
        if (!each) continue;
        const typed = edits[key] === undefined ? undefined : fitted(categoryId, key, edits[key]);
        if (typed === null) continue;
        chosen.push(typed === undefined ? each : { ...each, value: typed, source: 'read' });
      }
      // The currency has no row of its own: it goes with the amounts.
      const currency = offered.get('purchase.currency');
      if (currency && chosen.some((each) => each.key === 'purchase.total' || each.key === 'line.unitPrice')) chosen.push(currency);
      // What a person chose over something better known is their word.
      const sources = new Map<string, FactSource>(
        chosen.map((each) => [
          each.key,
          edits[each.key] !== undefined ? 'stated' : (nextSource(known.get(each.key)?.source, each.source, true) ?? 'stated'),
        ]),
      );
      await this.write(principal, tx, item, found, chosen, sources);
      const kept = [...new Set([...found.kept, ...keep])];
      const left = await this.offered(tx, await itemOf(tx, found.productId, found.assetId), { ...found, kept });
      return tx.itemCompletion.update({ where: { id }, data: { kept, status: left.details.length ? 'done' : 'closed' } });
    });
    return this.ofItem(principal, row.productId, row.assetId ?? undefined);
  }

  /** Nothing of it is wanted; the files stay with the item. */
  async close(principal: Principal, id: string) {
    const row = await this.find(principal, id);
    await inHousehold(this.prisma, principal, (tx) => tx.itemCompletion.update({ where: { id }, data: { status: 'closed' } }));
    return this.ofItem(principal, row.productId, row.assetId ?? undefined);
  }

  /** "Add it as a new item": the files go to a capture of their own and leave this item. */
  async separate(principal: Principal, id: string) {
    const row = await this.find(principal, id);
    const capture = await this.captures.create(principal, createCaptureSchema.parse({ evidenceIds: row.evidenceIds }));
    await inHousehold(this.prisma, principal, async (tx) => {
      const links = await tx.evidenceLink.findMany({
        where: { evidenceId: { in: row.evidenceIds }, ...(row.assetId ? { OR: [{ assetId: row.assetId }, { productId: row.productId }] } : { productId: row.productId }) },
        select: { id: true },
      });
      await this.evidence.removeLinks(principal, links.map((link) => link.id), tx);
      await tx.itemCompletion.update({ where: { id }, data: { status: 'closed' } });
    });
    return { captureId: capture.id };
  }

  /** "Complete my items": those with the most missing first. */
  async incomplete(principal: Principal, { page, pageSize }: { page: number; pageSize: number }) {
    return inHousehold(this.prisma, principal, async (tx) => {
      const products = await tx.product.findMany({
        where: { archivedAt: null },
        include: {
          assets: { where: { archivedAt: null }, include: { purchaseLines: { select: { warrantyUntil: true } }, evidenceLinks: { select: { id: true }, take: 1 } } },
          lots: { select: { placeId: true, _count: { select: { purchaseLines: true } } } },
          evidenceLinks: { select: { id: true }, take: 1 },
        },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      });
      const rows = products.flatMap((product) => {
        const one = product.assets.length === 1 ? product.assets[0] : undefined;
        const missing = missingOf({
          ...product,
          attributes: product.attributes as Record<string, unknown>,
          hasPhoto: product.evidenceLinks.length > 0 || product.assets.some((asset) => asset.evidenceLinks.length > 0),
          hasPlace: product.assets.some((asset) => asset.placeId) || product.lots.some((lot) => lot.placeId),
          hasPurchase: product.assets.some((asset) => asset.purchaseLines.length > 0) || product.lots.some((lot) => lot._count.purchaseLines > 0),
          asset: one && { serialNumber: one.serialNumber, hasWarranty: one.purchaseLines.some((line) => line.warrantyUntil) },
        });
        return missing.length ? [{ productId: product.id, name: product.name, missing }] : [];
      });
      rows.sort((a, b) => b.missing.length - a.missing.length);
      const total = rows.length;
      return { items: rows.slice((page - 1) * pageSize, page * pageSize), total, page, pageSize, totalPages: Math.ceil(total / pageSize) };
    });
  }

  private async missing(tx: Tx, { product, asset, line }: Item) {
    const photo = await tx.evidenceLink.count({ where: { OR: [{ productId: product.id }, { asset: { productId: product.id } }] }, take: 1 });
    return missingOf({
      ...product,
      attributes: product.attributes as Record<string, unknown>,
      hasPhoto: photo > 0,
      hasPlace: asset ? Boolean(asset.placeId) : product.assets.some((each) => each.placeId) || product.lots.some((lot) => lot.placeId),
      hasPurchase: Boolean(line),
      asset: asset && { serialNumber: asset.serialNumber, hasWarranty: Boolean(line?.warrantyUntil) },
    });
  }

  private async offered(tx: Tx, item: Item, row: Row) {
    const files = await tx.evidence.findMany({ where: { id: { in: row.evidenceIds } }, select: { id: true, mimeType: true } });
    const result = row.result as unknown as CompletionResult;
    const known = await knownOf(tx, item);
    const other = !result.sameThing && !row.kept.includes('other');
    const found = offer({
      result,
      categoryId: item.product.categoryId,
      known,
      files: row.evidenceIds.map((id) => ({ evidenceId: id, pdf: files.find((file) => file.id === id)?.mimeType === 'application/pdf' })),
      kept: row.kept,
      canBuy: Boolean(item.line || item.asset || item.lot),
    });
    // A different thing says nothing about this one.
    if (other || !result.sameThing) return { details: [], offered: new Map<string, Offered>(), known, categoryId: item.product.categoryId };
    return { ...found, known, categoryId: item.product.categoryId };
  }

  private async view(tx: Tx, item: Item, row: Row) {
    const lost = row.status === 'waiting' && Date.now() - row.createdAt.getTime() > LOST_MS;
    const status = lost ? 'failed' : row.status;
    const base = { id: row.id, status, code: lost ? 'IDENTIFY_FAILED' : row.code, evidenceIds: row.evidenceIds };
    if (status !== 'done') return { ...base, details: [], different: null, otherLines: 0 };
    const result = row.result as unknown as CompletionResult;
    const { details } = await this.offered(tx, item, row);
    return {
      ...base,
      details,
      different: result.sameThing ? null : { shows: result.shows?.slice(0, 200) ?? 'something else' },
      otherLines: result.purchase?.otherLines ?? 0,
    };
  }

  private async find(principal: Principal, id: string): Promise<Row> {
    const row = await inHousehold(this.prisma, principal, (tx) => tx.itemCompletion.findFirst({ where: { id } }));
    if (!row) throw completionNotFound();
    return row;
  }

  /** Through the commands of the contexts that own each record, in one transaction. */
  private async write(principal: Principal, tx: Tx, item: Item, row: Row, chosen: Offered[], sources: Map<string, FactSource>) {
    const { product, asset, lot, line } = item;
    const own = chosen.filter((each) => each.key === 'brand' || each.key === 'model' || each.key === 'description' || each.key.startsWith('attributes.') || each.key.startsWith('extra:'));
    if (own.length) {
      const attributes = own.filter((each) => each.key.startsWith('attributes.'));
      const extras = own.filter((each) => each.key.startsWith('extra:'));
      const details = (product.extraDetails as Array<{ label: string; value: string }>).filter((detail) => !extras.some((each) => each.key === `extra:${detail.label}`));
      const factSources = new Map(own.map((each) => [each.key.startsWith('extra:') ? 'extraDetails' : each.key, sources.get(each.key)!]));
      await this.products.fill(
        principal,
        product.id,
        () => ({
          columns: Object.fromEntries(own.filter((each) => !each.key.includes('.') && !each.key.includes(':')).map((each) => [each.key, String(each.value)])),
          attributes: attributes.length ? Object.fromEntries(attributes.map((each) => [each.key.slice('attributes.'.length), each.value])) : null,
          extraDetails: extras.length ? [...details, ...extras.map((each) => ({ label: each.key.slice(6), value: String(each.value) }))] : null,
          // Only the names of the fields: there is no page on the web.
          urls: new Map([...factSources.keys()].map((field) => [field, ''])),
        }),
        factSources,
        tx,
      );
    }
    const serial = chosen.find((each) => each.key === 'serialNumber');
    if (serial && asset) {
      await this.assets.update(principal, asset.id, { updatedAt: asset.updatedAt.toISOString(), serialNumber: String(serial.value) }, tx, sources.get(serial.key));
    }
    const header = Object.fromEntries(chosen.filter((each) => each.key.startsWith('purchase.')).map((each) => [each.key.slice(9), each.value]));
    const lineValues = Object.fromEntries(chosen.filter((each) => each.key.startsWith('line.')).map((each) => [each.key.slice(5), each.value]));
    const bought = chosen.filter((each) => each.key.startsWith('purchase.') || each.key.startsWith('line.'));
    if (!bought.length) return;
    const evidenceIds = [...new Set(bought.map((each) => each.evidenceId))];
    // Before any link: a shop's document is never taken as the item's picture.
    if ((row.result as unknown as CompletionResult).documentKind === 'invoice') await this.evidence.markInvoices(tx, evidenceIds);
    const source = { source: bought.every((each) => sources.get(each.key) !== 'stated') ? ('read' as const) : ('stated' as const) };
    if (line) {
      const lines = Object.keys(lineValues).length ? [{ id: line.id, ...lineValues }] : [];
      if (Object.keys(header).length || lines.length) await this.purchases.update(principal, line.purchaseId, { ...header, lines }, tx, source);
      await this.purchases.addLines(principal, line.purchaseId, { evidenceIds }, tx);
      return;
    }
    const target = asset ? { assetId: asset.id } : { lotId: lot!.id };
    const added = [{ ...target, description: product.name, quantity: asset ? 1 : undefined, ...lineValues }];
    // The same order may be recorded already (#60): the item joins it.
    const recorded = await this.purchases.findRecorded(tx, { ...header, evidenceIds });
    if (recorded) await this.purchases.addLines(principal, recorded.purchaseId, { lines: added, evidenceIds }, tx);
    else await this.purchases.record(principal, { ...header, lines: added, evidenceIds }, tx, source);
  }
}
