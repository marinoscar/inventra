import { Injectable } from '@nestjs/common';
import type { Principal } from '@marinoscar/platform-api/core';
import { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';

import { PrismaService } from '../../prisma/prisma.service';
import { inHousehold, lockActiveProduct, lockProduct } from '../catalog/catalog.scope';
import { AssetsService } from '../catalog/assets.service';
import { EvidenceService } from '../evidence/evidence.service';
import { PlacesService } from '../places/places.service';
import { PurchasesService } from '../stock/purchases.service';
import type { PurchaseLineInput } from '../stock/purchases.schemas';
import { stockError } from '../stock/stock.errors';
import { CaptureAcceptService, answered, closed, type Made } from './capture-accept.service';
import { captureError, naming, proposalNotFound, transition } from './capture.errors';
import { CaptureProducts } from './capture.products';
import { CaptureReader } from './capture.reader';
import type { AcceptInvoiceInput, UpdateInvoiceInput, UpdateLineInput } from './capture.schemas';
import { LIMITS, lockAcceptKey, lockPlacing, lockSession, settleSession } from './capture.scope';
import { SESSION_INCLUDE, trackAsOf } from './capture.view';
import { HEADER_FIELDS, candidateOf, headerOf, readHeaderOf, storedInvoice, unitPriceOf, type Header, type LineData, type PartResult } from './invoice.map';

type Tx = Prisma.TransactionClient;
const OPEN = ['ready', 'needs_answer'];
const identified = (header: Header) => Boolean(header.seller || header.purchasedOn || header.orderNumber || header.invoiceNumber);

/** What a person changes about a document, and the one way its lines become inventory and a purchase. */
@Injectable()
export class InvoiceAcceptService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly places: PlacesService,
    private readonly assets: AssetsService,
    private readonly evidence: EvidenceService,
    private readonly purchases: PurchasesService,
    private readonly accepts: CaptureAcceptService,
    private readonly known: CaptureProducts,
    private readonly reader: CaptureReader,
  ) {}

  async update(principal: Principal, sessionId: string, patch: UpdateInvoiceInput) {
    await inHousehold(this.prisma, principal, async (tx) => {
      await lockSession(tx, sessionId);
      const session = await tx.captureSession.findUniqueOrThrow({ where: { id: sessionId }, select: { purpose: true, invoice: true } });
      if (session.purpose !== 'invoice') throw captureError('CAPTURE_STATE');
      const stored = storedInvoice(session.invoice);
      await tx.captureSession.update({ where: { id: sessionId }, data: { invoice: { ...stored, header: { ...stored.header, ...patch } } } });
    });
    return this.reader.get(principal, sessionId);
  }

  async updateLine(principal: Principal, proposalId: string, { same }: UpdateLineInput) {
    const sessionId = await inHousehold(this.prisma, principal, async (tx) => {
      const seen = await tx.proposal.findUnique({ where: { id: proposalId }, select: { sessionId: true } });
      if (!seen) throw proposalNotFound();
      await lockSession(tx, seen.sessionId);
      const row = await tx.proposal.findUniqueOrThrow({ where: { id: proposalId } });
      if (!row.line) throw captureError('CAPTURE_STATE');
      transition(row, 'edit');
      await tx.proposal.update({ where: { id: proposalId }, data: { line: { ...(row.line as object), same } } });
      return seen.sessionId;
    });
    return this.reader.get(principal, sessionId);
  }

  /** Items, purchase and links in one transaction, all or nothing. */
  async accept(principal: Principal, sessionId: string, input: AcceptInvoiceInput, key: string) {
    const requestHash = createHash('sha256')
      .update(JSON.stringify(['invoice', sessionId, [...input.proposalIds].sort(), input.placeId ?? null, input.purchaseId ?? null]))
      .digest('hex');
    const accept = await inHousehold(
      this.prisma,
      principal,
      async (tx, orgId) => {
        await lockAcceptKey(tx, orgId, key);
        const first = await tx.captureAccept.findUnique({ where: { orgId_idempotencyKey: { orgId, idempotencyKey: key } } });
        if (first) {
          if (first.requestHash !== requestHash) throw stockError('IDEMPOTENCY_KEY_REUSED');
          return { id: first.id, items: answered(first.result as unknown as Made[]) };
        }
        await lockSession(tx, sessionId);
        // One at a time per household, so that the same order shared twice at once is seen.
        await lockPlacing(tx, orgId);
        const session = await tx.captureSession.findUniqueOrThrow({ where: { id: sessionId }, include: SESSION_INCLUDE });
        if (session.purpose !== 'invoice' || session.status === 'processing') throw captureError('CAPTURE_STATE');
        const found = await tx.proposal.findMany({
          where: { id: { in: input.proposalIds }, sessionId },
          include: { photos: { include: { photo: { select: { evidenceId: true } } }, orderBy: { position: 'asc' } } },
          orderBy: { position: 'asc' },
        });
        if (found.length !== input.proposalIds.length) throw proposalNotFound();

        const known = await this.known.read(tx, found.flatMap((proposal) => proposal.productId ?? []));
        const into = input.placeId === undefined ? session.placeId : input.placeId;
        const same = new Map<string, { assetId: string; productId: string }>();
        for (const proposal of found) {
          transition(proposal, 'accept');
          await naming(proposal.id, async () => {
            const place = proposal.placeId ?? into;
            if (place) await this.places.lockUsable(tx, place);
            const productId = candidateOf(proposal);
            if (!productId) return;
            await lockProduct(tx, productId, 'update');
            if (proposal.productId) await lockActiveProduct(tx, productId);
            const asset = (await this.assets.ofProduct(tx, productId)).find((each) => !each.archivedAt);
            if (!asset) return;
            const answer = (proposal.line as unknown as LineData).same;
            if (answer === null) throw captureError('CAPTURE_SAME_UNANSWERED');
            if (answer) same.set(proposal.id, { assetId: asset.id, productId });
          });
        }

        const header = headerOf(session);
        const evidenceIds = session.photos.filter((photo) => !photo.isLabel).map((photo) => photo.evidenceId).slice(0, 20);
        const own = storedInvoice(session.invoice).purchaseId;
        const mine = own && (await tx.purchase.count({ where: { id: own } })) ? own : undefined;
        const target = input.purchaseId ?? mine;
        if (!target) {
          const recorded = await this.purchases.findRecorded(tx, { ...header, evidenceIds });
          if (recorded) throw stockError('PURCHASE_EXISTS', { purchaseId: recorded.purchaseId });
        }
        const before = target ? await this.purchases.view(tx, target) : null;
        if (before && target !== mine) {
          const there = new Set(before.lines.map((line) => line.description));
          const twice = found.find((proposal) => there.has((proposal.line as unknown as LineData).text));
          if (twice) throw captureError('CAPTURE_LINE_RECORDED', { proposalId: twice.id });
        }

        // Before any link: a shop's document is never taken as an item's picture.
        await this.evidence.markInvoices(tx, evidenceIds);
        const { id: acceptId } = await tx.captureAccept.create({
          data: { orgId, sessionId, idempotencyKey: key, requestHash },
          select: { id: true },
        });
        const items: Made[] = [];
        const lines: PurchaseLineInput[] = [];
        const counts: number[] = [];
        for (const proposal of found) {
          const line = proposal.line as unknown as LineData;
          const quantity = proposal.quantity.toNumber();
          const common = { description: line.text, warrantyUntil: line.warrantyUntil };
          const one = same.get(proposal.id);
          if (one) {
            const { assetId, productId } = one;
            // It is the one already recorded: the purchase is added to it, and nothing to the inventory.
            const linkIds: string[] = [];
            for (const each of proposal.photos) {
              const made = await this.evidence.linkOnce(principal, each.photo.evidenceId, { assetId, page: line.page }, tx);
              if (made.created) linkIds.push(made.link.id);
            }
            items.push({ proposalId: proposal.id, productId, lotId: null, assetIds: [], movementId: null, createdProduct: false, linkIds });
            lines.push({ ...common, assetId, quantity: 1, unitPrice: line.amount });
            counts.push(1);
            continue;
          }
          const kind = trackAsOf(proposal, proposal.productId ? known.get(proposal.productId) : undefined);
          const made = await naming(proposal.id, () => this.accepts.add(principal, tx, acceptId, proposal, proposal.placeId ?? into, kind));
          items.push(made);
          const unitPrice = unitPriceOf(line.amount, quantity);
          if (kind === 'stock') lines.push({ ...common, lotId: made.lotId!, quantity, unitPrice });
          else lines.push(...made.assetIds.map((each) => ({ ...common, assetId: each, quantity: 1, unitPrice })));
          counts.push(kind === 'stock' ? 1 : made.assetIds.length);
        }

        const purchase = await this.record(principal, tx, session, header, evidenceIds, lines, target);
        const old = new Set(before?.lines.map((line) => line.id));
        const added = purchase.lines.filter((line) => !old.has(line.id)).map((line) => line.id);
        for (const [index, item] of items.entries()) {
          item.purchase = { id: purchase.id, created: !target, lineIds: added.splice(0, counts[index]) };
          await tx.proposal.update({ where: { id: item.proposalId }, data: { status: 'accepted', ...closed(principal, acceptId, item) } });
        }
        // Services and gift cards nobody ticked are not things to come back to.
        const left = await tx.proposal.findMany({ where: { sessionId, status: { in: OPEN } }, select: { id: true, line: true } });
        await tx.proposal.updateMany({
          where: { id: { in: left.filter((each) => (each.line as unknown as LineData).kind !== 'item').map((each) => each.id) } },
          data: { status: 'rejected', decidedByUserId: principal.userId, decidedAt: new Date() },
        });
        await tx.captureAccept.update({ where: { id: acceptId }, data: { result: items } });
        await tx.captureSession.update({
          where: { id: sessionId },
          data: {
            invoice: { ...storedInvoice(session.invoice), purchaseId: purchase.id },
            ...(input.placeId !== undefined ? { placeId: input.placeId } : {}),
          },
        });
        await settleSession(tx, sessionId);
        return { id: acceptId, items: answered(items) };
      },
      undefined,
      LIMITS,
    );
    return { accept, capture: await this.reader.get(principal, sessionId) };
  }

  /** What was read is recorded as `read`, then what the person changed as `stated`. */
  private async record(
    principal: Principal,
    tx: Tx,
    session: { invoice: unknown; groups: Array<{ result: unknown }>; photos: Array<{ id: string; evidenceId: string }> },
    header: Header,
    evidenceIds: string[],
    lines: PurchaseLineInput[],
    target: string | undefined,
  ) {
    if (target) return this.purchases.addLines(principal, target, { lines, evidenceIds }, tx);
    if (!identified(header)) throw stockError('PURCHASE_NEEDS_IDENTITY');
    const read = readHeaderOf(session);
    const asRead = identified(read);
    const made = await this.purchases.record(principal, { ...(asRead ? read : header), lines, evidenceIds }, tx, { source: asRead ? 'read' : 'stated' });
    const changed = Object.fromEntries(HEADER_FIELDS.filter((field) => header[field] !== read[field]).map((field) => [field, header[field]]));
    if (asRead && Object.keys(changed).length) await this.purchases.update(principal, made.id, changed, tx);
    // Where on the document each value was read.
    const evidenceOf = new Map(session.photos.map((photo) => [photo.id, photo.evidenceId]));
    for (const source of session.groups.flatMap((group) => (group.result as unknown as PartResult | null)?.sources ?? [])) {
      const evidenceId = evidenceOf.get(source.photoId);
      if (!evidenceId || source.field in changed) continue;
      await this.evidence.linkOnce(principal, evidenceId, { purchaseId: made.id, field: source.field, page: source.page, region: source.box ?? undefined }, tx);
    }
    return made;
  }
}
