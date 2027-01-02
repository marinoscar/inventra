import { Injectable } from '@nestjs/common';
import type { Principal } from '@marinoscar/platform-api/core';
import { JobsService } from '@marinoscar/platform-api/jobs';
import { SettingsResolver } from '@marinoscar/platform-api/settings';
import type { Prisma } from '@prisma/client';

import { PrismaService } from '../../prisma/prisma.service';
import { inHousehold } from '../catalog/catalog.scope';
import { ProductsService, type ProductFacts, type WebWrite } from '../catalog/products.service';
import { CAPTURE_LOOKUP_JOB } from './capture.job-types';
import { isTooVague, lookupInput, lookupKey, type Known, type LookupSubject, type PlannedValue } from './lookup.map';
import { webView, type WebView } from './lookup.view';
import { OPEN_STATUSES } from './proposal-state';

type Tx = Prisma.TransactionClient;
const REUSE_DAYS = 30;

export interface LineOfProposal {
  line?: string | null;
  shop?: string | null;
  codes?: string[];
}

/**
 * The one way to look something up on the web. A lookup is a row and, unless a
 * recent one answers it or it is too vague, a `capture.lookup` job; nobody
 * waits for it. Read it with `read`, or through the proposal that names it.
 */
@Injectable()
export class ItemLookupService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobsService,
    private readonly settings: SettingsResolver,
    private readonly products: ProductsService,
  ) {}

  /** The household setting "Look new items up on the web". */
  async automatic(orgId: string): Promise<boolean> {
    return (await this.settings.resolveSystem<{ lookUpNewItems: boolean }>('itemLookup', { orgId })).lookUpNewItems;
  }

  /**
   * In the caller's transaction: the id of the lookup of this subject, or null
   * when nothing of it may be sent. For a receipt line give `line` and `shop`.
   */
  async request(
    tx: Tx,
    { orgId, userId }: { orgId: string; userId: string },
    subject: LookupSubject,
    { productId }: { productId?: string } = {},
  ): Promise<string | null> {
    const input = lookupInput(subject);
    if (!input) return null;
    const key = lookupKey(input);
    const recent = await tx.itemLookup.findFirst({
      where: { key, status: { not: 'failed' }, createdAt: { gte: new Date(Date.now() - REUSE_DAYS * 86_400_000) } },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });
    if (recent) {
      if (productId) await tx.itemLookup.update({ where: { id: recent.id }, data: { productId } });
      return recent.id;
    }
    const vague = isTooVague(input);
    const { id } = await tx.itemLookup.create({
      data: { orgId, userId, key, input, productId, ...(vague ? { status: 'skipped', code: 'TOO_VAGUE', finishedAt: new Date() } : {}) },
      select: { id: true },
    });
    if (!vague) {
      await this.jobs.enqueueWithin(tx, {
        type: CAPTURE_LOOKUP_JOB,
        reason: 'upload',
        subjectType: 'item_lookup',
        subjectId: id,
        skipDedup: true,
        payload: { orgId, lookupId: id, userId },
        orgId,
      });
    }
    return id;
  }

  /**
   * Looks up the open proposals of a capture, unless the batch is switched off.
   * The caller checks `automatic` first and holds the capture's lock. `lines`:
   * the printed line and shop of a proposal from a receipt, by proposal id.
   */
  async forProposals(
    tx: Tx,
    orgId: string,
    sessionId: string,
    { ids, lines }: { ids?: string[]; lines?: ReadonlyMap<string, LineOfProposal> } = {},
  ): Promise<void> {
    const session = await tx.captureSession.findUnique({ where: { id: sessionId }, select: { userId: true, lookUp: true } });
    if (!session?.lookUp || !session.userId) return;
    const proposals = await tx.proposal.findMany({
      where: { sessionId, status: { in: [...OPEN_STATUSES] }, ...(ids ? { id: { in: ids } } : {}) },
      orderBy: { position: 'asc' },
    });
    for (const { id, name, brand, model, categoryId } of proposals) {
      const lookupId = await this.request(tx, { orgId, userId: session.userId }, { name, brand, model, categoryId, ...lines?.get(id) });
      await tx.proposal.update({ where: { id }, data: { lookupId, webChoice: null } });
    }
  }

  /** The rows of these lookups, by id. */
  async read(tx: Tx, ids: string[]) {
    const rows = ids.length ? await tx.itemLookup.findMany({ where: { id: { in: ids } } }) : [];
    return new Map(rows.map((row) => [row.id, row]));
  }

  /** What was found about an item: asked for it, or for the proposal it was added from. */
  ofProduct(principal: Principal, productId: string, choice: number | null = null): Promise<{ lookup: WebView | null }> {
    return inHousehold(this.prisma, principal, async (tx) => {
      const row = await this.latest(tx, productId);
      // Also answers 404 for another household's item.
      const detail = await this.products.detail(principal, productId);
      return { lookup: row ? webView(row, knownProduct({ product: detail, facts: detail.facts }), choice) : null };
    });
  }

  /** "Find out more". */
  async start(principal: Principal, productId: string) {
    const product = await this.products.detail(principal, productId);
    await inHousehold(this.prisma, principal, async (tx, orgId) => {
      const codes = product.codes.map(({ code }) => code);
      const { name, brand, model, categoryId } = product;
      await this.request(tx, { orgId, userId: principal.userId }, { name, brand, model, categoryId, codes }, { productId });
    });
    return this.ofProduct(principal, productId);
  }

  /** Adds the chosen details. One that would replace something stated, read or observed is left out. */
  async accept(principal: Principal, productId: string, { fields, choice }: { fields: string[]; choice?: number | null }) {
    await inHousehold(this.prisma, principal, async (tx) => {
      const row = await this.latest(tx, productId);
      if (!row) return;
      await this.products.addFromWeb(
        principal,
        productId,
        (known) => writeOf(known, webView(row, knownProduct(known), choice ?? null).values.filter((value) => value.change !== 'differs' && fields.includes(value.field))),
        tx,
      );
    });
    return this.ofProduct(principal, productId, choice ?? null);
  }

  private async latest(tx: Tx, productId: string) {
    const added = await tx.proposal.findMany({ where: { acceptedProductId: productId, lookupId: { not: null } }, select: { lookupId: true } });
    return tx.itemLookup.findFirst({
      where: { OR: [{ productId }, { id: { in: added.map((each) => each.lookupId!) } }] },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
  }
}

/** On an item, as in a review, only a suggested description may be bettered: a photo's values are stored as inferred too. */
const knownProduct = ({ product, facts }: ProductFacts): Known => ({
  name: product.name,
  brand: product.brand,
  model: product.model,
  description: product.description,
  categoryId: product.categoryId,
  attributes: (product.attributes ?? {}) as Known['attributes'],
  extraDetails: product.extraDetails as Known['extraDetails'],
  kept: (field) => field !== 'description' || facts.find((fact) => fact.field === field)?.source !== 'inferred',
});

function writeOf({ product }: ProductFacts, values: PlannedValue[]): WebWrite {
  const write: WebWrite = { columns: {}, attributes: null, extraDetails: null, urls: new Map() };
  for (const { field, value, url } of values) {
    write.urls.set(field, url);
    if (field.startsWith('attributes.')) (write.attributes ??= {})[field.slice(11)] = value;
    else if (field.startsWith('extra:')) {
      const label = field.slice(6);
      write.extraDetails ??= [...(product.extraDetails as Known['extraDetails'])];
      write.extraDetails = [...write.extraDetails.filter((each) => each.label.toLowerCase() !== label.toLowerCase()), { label, value: String(value) }];
    } else Object.assign(write.columns, { [field]: value });
  }
  return write;
}
