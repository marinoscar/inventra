import { HttpException, Injectable } from '@nestjs/common';
import { MAX_PROPOSALS, type Attributes } from '@app/shared';
import type { Principal } from '@marinoscar/platform-api/core';
import type { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';

import { PrismaService } from '../../prisma/prisma.service';
import { AssetsService } from '../catalog/assets.service';
import { inHousehold, lockActiveProduct } from '../catalog/catalog.scope';
import { ProductsService } from '../catalog/products.service';
import { EvidenceService } from '../evidence/evidence.service';
import { PlacesService } from '../places/places.service';
import { LotsService } from '../stock/lots.service';
import { MovementsService } from '../stock/movements.service';
import { stockError } from '../stock/stock.errors';
import { acceptNotFound, captureError, naming, proposalNotFound, transition } from './capture.errors';
import { CaptureMatching } from './capture.matching';
import { CaptureProducts } from './capture.products';
import { CaptureReader } from './capture.reader';
import { CaptureRecovery } from './capture.recovery';
import { LIMITS, lockAcceptKey, lockSession, settleSession } from './capture.scope';
import type { AcceptInput, AcceptedItem } from './capture.schemas';
import { trackAsOf } from './capture.view';
import { MAX_ASSETS } from './identify.map';

const INCLUDE = {
  photos: { include: { photo: { select: { evidenceId: true } } }, orderBy: [{ position: 'asc' }, { photoId: 'asc' }] },
} satisfies Prisma.ProposalInclude;
type Proposal = Prisma.ProposalGetPayload<{ include: typeof INCLUDE }>;
type Region = { x: number; y: number; w: number; h: number };
/**
 * What an accept stores: also the evidence links it made, and those it found
 * already there, so that undo takes back only what no standing accept relies on.
 */
type Made = AcceptedItem & { linkIds?: string[]; usedLinkIds?: string[] };
const answered = (items: Made[]): AcceptedItem[] => items.map(({ linkIds: _linkIds, usedLinkIds: _usedLinkIds, ...item }) => item);
const linksOf = (items: Made[]) => items.flatMap((item) => [...(item.linkIds ?? []), ...(item.usedLinkIds ?? [])]);
type Tx = Prisma.TransactionClient;

/** The product's fields a proposal fills, under the names facts use. */
const PRODUCT_FACTS = ['name', 'description', 'looks', 'usedFor', 'alsoCalled', 'labelText', 'brand', 'model', 'categoryId', 'extraDetails'];

const requestHashOf = (sessionId: string, { proposalIds, placeId }: AcceptInput) =>
  createHash('sha256').update(JSON.stringify([sessionId, [...proposalIds].sort(), placeId ?? null])).digest('hex');

/** One movement per proposal and accept, within the 80 characters a key may have. */
const movementKey = (what: string, proposalId: string, acceptId: string) => `${what}:${proposalId}:${acceptId.replaceAll('-', '')}`;

/** What the chosen proposals point at, each once and in order, with the first that names it. */
function inOrder(found: readonly Proposal[], pointsAt: (proposal: Proposal) => string | null): Array<[string, string]> {
  const first = new Map<string, string>();
  for (const proposal of found) {
    const id = pointsAt(proposal);
    if (id && !first.has(id)) first.set(id, proposal.id);
  }
  return [...first].sort(([a], [b]) => (a < b ? -1 : 1));
}

/** The fields nobody touched: they are stored as suggested, not as said. */
function untouched(proposal: Proposal): Set<string> {
  const attributes = Object.keys(proposal.attributes as Attributes).map((key) => `attributes.${key}`);
  const all = [...PRODUCT_FACTS, ...attributes, 'quantity', 'expiresOn'];
  return new Set(all.filter((field) => !proposal.editedFields.includes(field)));
}

/**
 * The one way a proposal becomes inventory. It writes no table of the catalog,
 * stock or evidence: it calls their commands inside one transaction, all or
 * nothing.
 */
@Injectable()
export class CaptureAcceptService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly places: PlacesService,
    private readonly products: ProductsService,
    private readonly assets: AssetsService,
    private readonly lots: LotsService,
    private readonly movements: MovementsService,
    private readonly evidence: EvidenceService,
    private readonly reader: CaptureReader,
    private readonly matching: CaptureMatching,
    private readonly known: CaptureProducts,
    private readonly recovery: CaptureRecovery,
  ) {}

  async accept(principal: Principal, sessionId: string, input: AcceptInput, key: string) {
    const requestHash = requestHashOf(sessionId, input);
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
        // A product archived since the screen was read stops nothing: that row is matched again.
        await this.matching.rematchArchived(tx, { id: { in: input.proposalIds }, sessionId }, { ask: false });
        const found = await tx.proposal.findMany({
          where: { id: { in: input.proposalIds }, sessionId },
          include: INCLUDE,
          orderBy: { position: 'asc' },
        });
        if (found.length !== input.proposalIds.length) throw proposalNotFound();
        for (const proposal of found) {
          transition(proposal, 'accept');
          // Its values are about to change with its photos; a reading nothing will finish is not waited for.
          if (proposal.photoReading === 'reading' && !(await this.recovery.failAbandonedPhotoReading(tx, proposal.id))) {
            throw captureError('PHOTOS_BEING_READ', { proposalId: proposal.id });
          }
        }

        const session = await tx.captureSession.findUniqueOrThrow({ where: { id: sessionId }, select: { placeId: true, purpose: true } });
        if (session.purpose !== 'items') throw captureError('CAPTURE_STATE');
        const placeOf = (proposal: Proposal) => proposal.placeId ?? (input.placeId === undefined ? session.placeId : input.placeId);
        // Products, then places, as everywhere: locked up front and in order, so two accepts never wait on each other.
        for (const [id, proposalId] of inOrder(found, (proposal) => proposal.productId)) {
          await naming(proposalId, () => lockActiveProduct(tx, id));
        }
        for (const [id, proposalId] of inOrder(found, placeOf)) await naming(proposalId, () => this.places.lockUsable(tx, id));

        const { id: acceptId } = await tx.captureAccept.create({
          data: { orgId, sessionId, idempotencyKey: key, requestHash },
          select: { id: true },
        });
        const known = await this.known.read(tx, found.flatMap((proposal) => proposal.productId ?? []));
        const items: Made[] = [];
        for (const proposal of found) {
          const product = proposal.productId ? known.get(proposal.productId) : undefined;
          const item = await naming(proposal.id, () =>
            this.add(principal, tx, acceptId, proposal, placeOf(proposal), trackAsOf(proposal, product)),
          );
          items.push(item);
          await tx.proposal.update({
            where: { id: proposal.id },
            data: {
              status: 'accepted',
              labelReading: null,
              photoReading: null,
              acceptId,
              acceptedProductId: item.productId,
              acceptedLotId: item.lotId,
              acceptedAssetIds: item.assetIds,
              acceptedMovementId: item.movementId,
              createdProduct: item.createdProduct,
              decidedByUserId: principal.userId,
              decidedAt: new Date(),
            },
          });
        }
        await tx.captureAccept.update({ where: { id: acceptId }, data: { result: items } });
        // The place chosen now is where the next things start.
        if (input.placeId !== undefined) await tx.captureSession.update({ where: { id: sessionId }, data: { placeId: input.placeId } });
        await settleSession(tx, sessionId);
        return { id: acceptId, items: answered(items) };
      },
      undefined,
      LIMITS,
    );
    return { accept, capture: await this.reader.get(principal, sessionId) };
  }

  /**
   * Reverses everything one accept made, in one transaction: the movements are
   * undone, and assets and products it created are archived. The proposals are
   * ready again. Undoing it twice changes nothing.
   */
  async undo(principal: Principal, sessionId: string, acceptId: string) {
    await inHousehold(
      this.prisma,
      principal,
      async (tx) => {
        await lockSession(tx, sessionId);
        const accept = await tx.captureAccept.findUnique({ where: { id: acceptId } });
        if (!accept || accept.sessionId !== sessionId) throw acceptNotFound();
        // A place is archived or deleted on its own screen, not undone from here.
        if (!Array.isArray(accept.result)) throw captureError('CAPTURE_STATE');
        if (accept.undoneAt) return;
        const items = (accept.result as unknown as Made[]).slice(0, MAX_PROPOSALS);
        await this.evidence.removeLinks(principal, await this.ownLinks(tx, sessionId, acceptId, items), tx);
        for (const item of [...items].reverse()) await this.takeBack(principal, tx, acceptId, item);
        await tx.captureAccept.update({ where: { id: acceptId }, data: { undoneAt: new Date() } });
        const proposals = await tx.proposal.findMany({ where: { acceptId, status: 'accepted' }, select: { id: true, status: true } });
        for (const proposal of proposals) {
          await tx.proposal.update({
            where: { id: proposal.id },
            data: {
              status: transition(proposal, 'undo'),
              acceptId: null,
              acceptedProductId: null,
              acceptedLotId: null,
              acceptedAssetIds: [],
              acceptedMovementId: null,
              createdProduct: false,
              decidedByUserId: null,
              decidedAt: null,
            },
          });
        }
        await settleSession(tx, sessionId);
      },
      undefined,
      LIMITS,
    );
    return this.reader.get(principal, sessionId);
  }

  /** One proposal into one product (new or known) with its stock or assets, and the photo as evidence. */
  private async add(
    principal: Principal,
    tx: Tx,
    acceptId: string,
    proposal: Proposal,
    placeId: string | null,
    kind: 'stock' | 'asset',
  ): Promise<Made> {
    const suggested = untouched(proposal);
    const quantity = proposal.quantity.toNumber();
    if (kind === 'asset' && !(Number.isInteger(quantity) && quantity <= MAX_ASSETS)) {
      throw captureError('CAPTURE_ASSET_QUANTITY', { proposalId: proposal.id });
    }
    const expiresOn = proposal.expiresOn?.toISOString().slice(0, 10);

    let productId = proposal.productId;
    const createdProduct = !productId;
    if (!productId) {
      const created = await this.products.create(
        principal,
        {
          name: proposal.name,
          description: proposal.description,
          looks: proposal.looks,
          usedFor: proposal.usedFor,
          alsoCalled: proposal.alsoCalled,
          labelText: proposal.labelText,
          brand: proposal.brand,
          model: proposal.model,
          categoryId: proposal.categoryId,
          attributes: proposal.attributes as Attributes,
          extraDetails: proposal.extraDetails as Array<{ label: string; value: string }>,
        },
        tx,
        { suggested },
      );
      productId = created.id;
    }

    let lotId: string | null = null;
    let movementId: string | null = null;
    const assetIds: string[] = [];
    if (kind === 'stock') {
      const done = await this.movements.receive(
        principal,
        { productId, placeId, quantity, expiresOn },
        { key: movementKey('capture', proposal.id, acceptId), via: 'capture', suggested },
        tx,
      );
      lotId = done.lots[0]!.id;
      movementId = done.movement.id;
    } else {
      for (let index = 0; index < quantity; index += 1) {
        assetIds.push((await this.assets.create(principal, { productId, placeId }, tx)).id);
      }
    }

    // Every photo of it, the main one first, then the photo of its label.
    const main = (photo: { photoId: string }) => Number(photo.photoId === proposal.photoId);
    const proofs: Array<{ evidenceId: string; region: Region | undefined }> = [...proposal.photos]
      .sort((a, b) => main(b) - main(a))
      .map((each) => ({ evidenceId: each.photo.evidenceId, region: (each.box as Region | null) ?? undefined }));
    const label = proposal.labelPhotoId
      ? await tx.capturePhoto.findUnique({ where: { id: proposal.labelPhotoId }, select: { evidenceId: true } })
      : null;
    if (label && !proofs.some((proof) => proof.evidenceId === label.evidenceId)) {
      proofs.push({ evidenceId: label.evidenceId, region: undefined });
    }
    const linkIds: string[] = [];
    const usedLinkIds: string[] = [];
    for (const proof of proofs) {
      const link = async (target: { productId: string } | { assetId: string } | { movementId: string }) => {
        const made = await this.evidence.linkOnce(principal, proof.evidenceId, { ...target, region: proof.region }, tx);
        (made.created ? linkIds : usedLinkIds).push(made.link.id);
      };
      if (kind === 'stock' || createdProduct) await link({ productId });
      for (const assetId of assetIds) await link({ assetId });
      if (movementId) await link({ movementId });
    }
    return { proposalId: proposal.id, productId, lotId, assetIds, movementId, createdProduct, linkIds, usedLinkIds };
  }

  /**
   * The links this undo removes: those an accept made (this one, or an earlier
   * one already undone) that no other standing accept relies on. A link a person
   * added by hand is no accept's, and stays.
   *
   * Only a capture holding one of the same stored photos can rely on one, so
   * those accepts are read once and the rest is worked out here.
   */
  private async ownLinks(tx: Tx, sessionId: string, acceptId: string, items: Made[]): Promise<string[]> {
    const linkIds = [...new Set(linksOf(items))];
    if (linkIds.length === 0) return [];
    const photos = await tx.capturePhoto.findMany({ where: { sessionId }, select: { evidenceId: true } });
    const others = await tx.captureAccept.findMany({
      where: { id: { not: acceptId }, session: { photos: { some: { evidenceId: { in: photos.map((photo) => photo.evidenceId) } } } } },
      select: { result: true, undoneAt: true },
    });
    const relied = new Set<string>();
    const made = new Set(items.flatMap((item) => item.linkIds ?? []));
    for (const other of others) {
      // An accept of a place holds no items, and no links.
      if (!Array.isArray(other.result)) continue;
      const theirs = other.result as unknown as Made[];
      if (other.undoneAt === null) for (const id of linksOf(theirs)) relied.add(id);
      for (const id of theirs.flatMap((item) => item.linkIds ?? [])) made.add(id);
    }
    return linkIds.filter((id) => !relied.has(id) && made.has(id));
  }

  private async takeBack(principal: Principal, tx: Tx, acceptId: string, item: Made): Promise<void> {
    if (item.movementId) {
      try {
        await this.movements.undo(principal, item.movementId, { key: movementKey('cap-undo', item.proposalId, acceptId), via: 'capture' }, tx);
      } catch (error) {
        // Someone undid this one from the history already: it is gone, which is what was asked.
        const body = error instanceof HttpException ? (error.getResponse() as { code?: string }) : null;
        if (body?.code !== 'ALREADY_UNDONE') throw error;
      }
    }
    for (const assetId of item.assetIds) {
      // Moved or disposed of since: that happened to a real thing, so it is not hidden.
      if (await this.movements.hasStandingMovements(tx, assetId)) {
        throw stockError('UNDO_NOT_POSSIBLE', { proposalId: item.proposalId }, 'Something changed since, so this cannot be undone.');
      }
      await this.assets.setArchived(principal, assetId, true, tx);
    }
    if (item.createdProduct) {
      const others = (await this.assets.ofProduct(tx, item.productId)).some((asset) => !asset.archivedAt);
      // Kept when something else has been added to it since.
      if (!others && (await this.lots.stockLeft(tx, item.productId)).isZero()) {
        await this.products.setArchived(principal, item.productId, true, {}, tx);
      }
    }
  }
}
