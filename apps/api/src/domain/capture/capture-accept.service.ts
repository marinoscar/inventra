import { Injectable, NotFoundException } from '@nestjs/common';
import { MAX_PROPOSALS, type Attributes } from '@app/shared';
import type { Principal } from '@marinoscar/platform-api/core';
import { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';

import { PrismaService } from '../../prisma/prisma.service';
import { PurchasesService } from '../stock/purchases.service';
import { storedInvoice, type LineData } from './invoice.map';
import { AssetsService } from '../catalog/assets.service';
import { inHousehold, lockActiveProduct, lockProduct } from '../catalog/catalog.scope';
import { ProductsService } from '../catalog/products.service';
import { EvidenceService } from '../evidence/evidence.service';
import { PlacesService } from '../places/places.service';
import { ItemsService } from '../stock/items.service';
import { MovementsService } from '../stock/movements.service';
import { PutAwayService } from '../stock/put-away.service';
import { stockError } from '../stock/stock.errors';
import { acceptNotFound, captureError, naming, proposalNotFound, transition } from './capture.errors';
import { chooseWaiting } from './bought-before';
import { CaptureMatching } from './capture.matching';
import { withWeb } from './lookup.view';
import { CapturePresence } from './capture.presence';
import { CaptureProducts } from './capture.products';
import { CaptureReader } from './capture.reader';
import { CaptureRecovery } from './capture.recovery';
import type { ProposalAction } from './proposal-state';
import { LIMITS, lockAcceptKey, lockPlacing, lockSession, settleSession } from './capture.scope';
import type { AcceptInput, AcceptedItem, AlreadyHereAction, AlreadyHereInput, BoughtBeforeInput } from './capture.schemas';
import { sameThing, scopeOf } from './already-here';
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
 * `action`: it was an answer to "already here", not an add.
 */
export type Made = AcceptedItem & {
  purchase?: { id: string; created: boolean; lineIds: string[] };
  linkIds?: string[];
  usedLinkIds?: string[];
  action?: AlreadyHereAction | 'bought_here' | 'bought_more';
  quantity?: number;
};
export const answered = (items: Made[]): AcceptedItem[] =>
  items.map(({ linkIds: _linkIds, usedLinkIds: _usedLinkIds, action: _action, quantity: _quantity, purchase: _purchase, ...item }) => item);
/** What a command that closes a proposal writes on it. */
export const closed = (principal: Principal, acceptId: string, item: Made) => ({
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
});
const linksOf = (items: Made[]) => items.flatMap((item) => [...(item.linkIds ?? []), ...(item.usedLinkIds ?? [])]);
type Tx = Prisma.TransactionClient;
/** The links of both, so that an undo takes all of them back. */
const mergeLinks = (a: Made, b: { linkIds: string[]; usedLinkIds: string[] }) => ({
  linkIds: [...(a.linkIds ?? []), ...b.linkIds],
  usedLinkIds: [...(a.usedLinkIds ?? []), ...b.usedLinkIds],
});
type Target = { productId: string } | { assetId: string } | { movementId: string };

/** What each answer to "already here" does to the proposal. What puts a number in needs its question answered. */
const ACTION_TRANSITIONS = {
  keep_photos: 'keep',
  another: 'edit',
  set_count: 'accept',
  add_more: 'accept',
  leave: 'reject',
} as const satisfies Record<AlreadyHereAction, ProposalAction>;

/** The product's fields a proposal fills, under the names facts use. */
const PRODUCT_FACTS = ['name', 'description', 'looks', 'usedFor', 'alsoCalled', 'labelText', 'brand', 'model', 'categoryId', 'extraDetails'];

const hashOf = (request: unknown[]) => createHash('sha256').update(JSON.stringify(request)).digest('hex');
const requestHashOf = (sessionId: string, { proposalIds, placeId }: AcceptInput) =>
  hashOf([sessionId, [...proposalIds].sort(), placeId ?? null]);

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
    private readonly items: ItemsService,
    private readonly movements: MovementsService,
    private readonly evidence: EvidenceService,
    private readonly reader: CaptureReader,
    private readonly matching: CaptureMatching,
    private readonly known: CaptureProducts,
    private readonly recovery: CaptureRecovery,
    private readonly presence: CapturePresence,
    private readonly putAway: PutAwayService,
    private readonly purchases: PurchasesService,
  ) {}

  async accept(principal: Principal, sessionId: string, input: AcceptInput, key: string) {
    const requestHash = requestHashOf(sessionId, input);
    const accept = await inHousehold(
      this.prisma,
      principal,
      async (tx, orgId) => {
        await lockAcceptKey(tx, orgId, key);
        const first = await this.first(tx, orgId, key, requestHash);
        if (first) return { id: first.id, items: answered(first.result as unknown as Made[]) };
        await lockSession(tx, sessionId);
        const session = await tx.captureSession.findUniqueOrThrow({ where: { id: sessionId }, select: { placeId: true, purpose: true } });
        // The place everything without its own goes to: the one given now, else the capture's.
        const into = input.placeId === undefined ? session.placeId : input.placeId;
        // Going into a place, it is compared with what is there, so adding to places is one at a time.
        if (into) await lockPlacing(tx, orgId);
        // A product archived since the screen was read stops nothing: that row is matched again.
        await this.matching.rematchArchived(tx, { id: { in: input.proposalIds }, sessionId }, { ask: false });
        if (into) await this.matching.catchUp(tx, { id: { in: input.proposalIds }, sessionId });
        const found = await tx.proposal.findMany({
          where: { id: { in: input.proposalIds }, sessionId },
          include: INCLUDE,
          orderBy: { position: 'asc' },
        });
        if (found.length !== input.proposalIds.length) throw proposalNotFound();
        for (const proposal of found) {
          transition(proposal, 'accept');
          await this.assertRead(tx, proposal);
        }

        if (session.purpose !== 'items') throw captureError('CAPTURE_STATE');
        const placeOf = (proposal: Proposal) => proposal.placeId ?? into;
        // Products, then places, as everywhere: locked up front and in order, so two accepts never wait on each other.
        // In a capture of a place for update: nothing else is added to them while "already here" is decided.
        for (const [id, proposalId] of inOrder(found, (proposal) => proposal.productId)) {
          await naming(proposalId, async () => {
            if (into) await lockProduct(tx, id, 'update');
            await lockActiveProduct(tx, id);
          });
        }
        for (const [id, proposalId] of inOrder(found, placeOf)) await naming(proposalId, () => this.places.lockUsable(tx, id));

        const known = await this.known.read(tx, found.flatMap((proposal) => proposal.productId ?? []));
        // Worked out again now: someone may have added it since the list was read.
        const standings = await this.presence.read(
          tx,
          found.map((proposal) => ({ proposal, capturePlaceId: into })),
          known,
        );
        const here = found.find((proposal) => standings.get(proposal.id)?.alreadyHere);
        if (here) throw captureError('ALREADY_HERE', { proposalId: here.id });
        // It is a question: adding never answers it.
        const added = await tx.proposal.findMany({ where: { sessionId, status: 'accepted' } });
        const asked = await this.presence.read(
          tx,
          found.map((proposal) => ({ proposal, capturePlaceId: into, added })),
          known,
        );
        const bought = found.find((proposal) => asked.get(proposal.id)?.boughtBefore);
        if (bought) throw captureError('BOUGHT_BEFORE', { proposalId: bought.id });

        const { id: acceptId } = await tx.captureAccept.create({
          data: { orgId, sessionId, idempotencyKey: key, requestHash },
          select: { id: true },
        });
        const items: Made[] = [];
        for (const proposal of found) {
          const product = proposal.productId ? known.get(proposal.productId) : undefined;
          const item = await naming(proposal.id, () =>
            this.add(principal, tx, acceptId, proposal, placeOf(proposal), trackAsOf(proposal, product)),
          );
          items.push(item);
          await tx.proposal.update({ where: { id: proposal.id }, data: { status: 'accepted', ...closed(principal, acceptId, item) } });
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
   * What a person does with something that is already here. Each is recorded as
   * an accept, so the same key answers the same and `undo` takes it back. For
   * something counted, setting the count, adding more and leaving it are about
   * every undecided row that shows it there (`sameThing`), in one record.
   * `quantity` is the number the person was shown: another one refuses.
   */
  async alreadyHere(principal: Principal, proposalId: string, { action, quantity }: AlreadyHereInput, key: string) {
    const requestHash = hashOf(['already-here', proposalId, action, quantity ?? null]);
    const sessionId = await inHousehold(
      this.prisma,
      principal,
      async (tx, orgId) => {
        const seen = await tx.proposal.findUnique({ where: { id: proposalId }, select: { sessionId: true } });
        if (!seen) throw proposalNotFound();
        const { sessionId } = seen;
        await lockAcceptKey(tx, orgId, key);
        if (await this.first(tx, orgId, key, requestHash)) return sessionId;
        await lockSession(tx, sessionId);
        await lockPlacing(tx, orgId);
        const session = await tx.captureSession.findUniqueOrThrow({ where: { id: sessionId }, select: { placeId: true, purpose: true, status: true } });
        if (session.purpose !== 'items') throw captureError('CAPTURE_STATE');
        await this.matching.rematchArchived(tx, { sessionId }, { ask: false });
        if (session.placeId) await this.matching.catchUp(tx, { sessionId });
        const rows = await tx.proposal.findMany({ where: { sessionId }, include: INCLUDE, orderBy: { position: 'asc' } });
        const proposal = rows.find((row) => row.id === proposalId);
        if (!proposal) throw proposalNotFound();
        const adds = action === 'set_count' || action === 'add_more';
        transition(proposal, ACTION_TRANSITIONS[action]);

        if (proposal.productId) await lockProduct(tx, proposal.productId, 'update');
        const known = await this.known.read(tx, proposal.productId ? [proposal.productId] : []);
        const capture = { rows, looking: session.status === 'processing' };
        const standings = await this.presence.read(tx, [{ proposal, capturePlaceId: session.placeId, capture }], known);
        const here = standings.get(proposal.id)!.alreadyHere;
        if (!here) throw captureError('NOT_ALREADY_HERE', { proposalId });
        if (action === 'set_count') {
          if (!here.counted) throw captureError('CAPTURE_NOT_COUNTED', { proposalId });
          // More photos may show more of it, and the count would come out short.
          if (here.blocked === 'looking') throw captureError('CAPTURE_STILL_LOOKING', { proposalId });
        }
        if (adds && quantity !== (action === 'set_count' ? here.seen : here.toAdd)) throw captureError('ALREADY_HERE_CHANGED', { proposalId });

        const together = here.counted && (adds || action === 'leave');
        const targets = together ? await this.sameRows(tx, rows, here, session.placeId!) : [proposal];
        for (const target of targets) {
          transition(target, ACTION_TRANSITIONS[action]);
          if (action !== 'leave') await this.assertRead(tx, target);
        }
        const placeOf = (target: Proposal) => target.placeId ?? session.placeId!;
        if (adds) for (const [id, of] of inOrder(targets, placeOf)) await naming(of, () => this.places.lockUsable(tx, id));

        const { id: acceptId } = await tx.captureAccept.create({
          data: { orgId, sessionId, idempotencyKey: key, requestHash },
          select: { id: true },
        });
        const nothing = (target: Proposal): Made => ({
          action,
          proposalId: target.id,
          productId: here.productId,
          lotId: null,
          assetIds: [],
          movementId: null,
          createdProduct: false,
          ...(adds ? { quantity: quantity! } : {}),
        });
        const items: Made[] = [];
        let counted: string | null = null;
        for (const target of targets) {
          let item = nothing(target);
          if (action === 'add_more') {
            const kind = trackAsOf(target, known.get(here.productId));
            item = { ...item, ...(await naming(target.id, () => this.add(principal, tx, acceptId, target, placeOf(target), kind))) };
          } else if (action === 'set_count') {
            // One movement sets the number; the photos of every row are its proof.
            if (!counted) {
              counted = await this.setCount(principal, tx, acceptId, target, session.placeId!, placeOf(target), quantity!);
              item.movementId = counted;
            }
            item = { ...item, ...(await this.linkPhotos(principal, tx, target, [{ productId: here.productId }, { movementId: counted }])) };
          } else if (action === 'keep_photos') {
            item = { ...item, ...(await this.keepPhotos(principal, tx, target, here.productId, session.placeId!)) };
          }
          items.push(item);
        }
        await tx.captureAccept.update({ where: { id: acceptId }, data: { result: items } });

        if (action === 'another') {
          await tx.proposal.update({ where: { id: proposalId }, data: { anotherOfProductId: here.productId } });
        } else {
          for (const [index, target] of targets.entries()) {
            const status = transition(target, ACTION_TRANSITIONS[action]);
            await tx.proposal.update({ where: { id: target.id }, data: { status, ...closed(principal, acceptId, items[index]!) } });
          }
          await settleSession(tx, sessionId);
        }
        return sessionId;
      },
      undefined,
      LIMITS,
    );
    return this.reader.get(principal, sessionId);
  }

  /**
   * "Are these the ones you bought?". `here`: those with no place move into the
   * proposal's place and nothing is counted twice; what the photos show beyond
   * them is added. `more`: all of it is added. Recorded as an accept, so the
   * same key answers the same and `undo` takes it back.
   */
  async boughtBefore(principal: Principal, proposalId: string, { answer, quantity, purchaseId }: BoughtBeforeInput, key: string) {
    const requestHash = hashOf(['bought-before', proposalId, answer, quantity, purchaseId ?? null]);
    const sessionId = await inHousehold(
      this.prisma,
      principal,
      async (tx, orgId) => {
        const seen = await tx.proposal.findUnique({ where: { id: proposalId }, select: { sessionId: true } });
        if (!seen) throw proposalNotFound();
        const { sessionId } = seen;
        await lockAcceptKey(tx, orgId, key);
        if (await this.first(tx, orgId, key, requestHash)) return sessionId;
        await lockSession(tx, sessionId);
        await lockPlacing(tx, orgId);
        const session = await tx.captureSession.findUniqueOrThrow({ where: { id: sessionId }, select: { placeId: true, purpose: true } });
        if (session.purpose !== 'items') throw captureError('CAPTURE_STATE');
        await this.matching.rematchArchived(tx, { sessionId }, { ask: false });
        const rows = await tx.proposal.findMany({ where: { sessionId }, include: INCLUDE, orderBy: { position: 'asc' } });
        const proposal = rows.find((row) => row.id === proposalId);
        if (!proposal) throw proposalNotFound();
        transition(proposal, 'accept');
        await this.assertRead(tx, proposal);
        const productId = proposal.productId;
        if (!productId) throw captureError('BOUGHT_BEFORE_CHANGED', { proposalId });
        await lockProduct(tx, productId, 'update');
        const placeId = proposal.placeId ?? session.placeId;
        if (answer === 'here' && !placeId) throw captureError('CAPTURE_NEEDS_PLACE', { proposalId });
        if (placeId) await naming(proposalId, () => this.places.lockUsable(tx, placeId));
        const known = await this.known.read(tx, [productId]);
        const standings = await this.presence.read(tx, [{ proposal, capturePlaceId: session.placeId, added: rows }], known);
        const bought = standings.get(proposal.id)!.boughtBefore;
        const total = proposal.quantity.toNumber();
        if (!bought || quantity !== (answer === 'here' ? bought.move : total)) {
          throw captureError('BOUGHT_BEFORE_CHANGED', { proposalId });
        }

        const { id: acceptId } = await tx.captureAccept.create({
          data: { orgId, sessionId, idempotencyKey: key, requestHash },
          select: { id: true },
        });
        const action = answer === 'here' ? 'bought_here' : 'bought_more';
        const kind = trackAsOf(proposal, known.get(productId));
        const items: Made[] = [];
        if (answer === 'here') {
          const waiting = this.presence.waitingFor(await this.putAway.waiting(tx, [productId]), productId, rows);
          const picked = chooseWaiting(bought.move, waiting, purchaseId);
          const targets: Target[] = [{ productId }];
          for (const [index, { thing, amount }] of picked.entries()) {
            const done = await naming(proposalId, () =>
              this.movements.move(
                principal,
                { lotId: thing.lotId ?? undefined, assetId: thing.assetId ?? undefined, toPlaceId: placeId!, quantity: amount },
                { key: `capbuy:${acceptId.replaceAll('-', '')}:${index}`, via: 'capture' },
                tx,
              ),
            );
            const movementId = done.movement.id;
            if (thing.assetId) targets.push({ assetId: thing.assetId });
            targets.push({ movementId });
            items.push({ action, proposalId, productId, lotId: null, assetIds: [], movementId, createdProduct: false, quantity: bought.move });
          }
          if (bought.add > 0) {
            const rest = { ...proposal, quantity: new Prisma.Decimal(bought.add) };
            items.push({ action, quantity: bought.move, ...(await naming(proposalId, () => this.add(principal, tx, acceptId, rest, placeId, kind))) });
          }
          items[0] = { ...items[0]!, ...mergeLinks(items[0]!, await this.linkPhotos(principal, tx, proposal, targets)) };
        } else {
          items.push({ action, quantity: total, ...(await naming(proposalId, () => this.add(principal, tx, acceptId, proposal, placeId, kind))) });
        }
        await tx.captureAccept.update({ where: { id: acceptId }, data: { result: items } });
        const last = items.at(-1)!;
        await tx.proposal.update({
          where: { id: proposalId },
          data: { status: 'accepted', ...closed(principal, acceptId, { ...last, assetIds: items.flatMap((item) => item.assetIds) }) },
        });
        await settleSession(tx, sessionId);
        return sessionId;
      },
      undefined,
      LIMITS,
    );
    return this.reader.get(principal, sessionId);
  }

  /** The undecided rows that are one number, as "already here" counts them. */
  private async sameRows(tx: Tx, rows: readonly Proposal[], here: { productId: string; scopePlaceId: string }, capturePlaceId: string) {
    const branches = await this.places.branches(tx, [capturePlaceId, ...rows.flatMap((row) => row.placeId ?? [])]);
    const branchOf = (id: string) => branches.get(id) ?? new Set<string>();
    const ids = new Set(
      sameThing(
        rows.map((row) => ({ ...row, quantity: row.quantity.toNumber() })),
        here.productId,
        capturePlaceId,
        here.scopePlaceId,
        branchOf,
      ).map((row) => row.id),
    );
    return rows.filter((row) => ids.has(row.id));
  }

  /** The accept already made with this key, for the same request. */
  private async first(tx: Tx, orgId: string, key: string, requestHash: string) {
    const first = await tx.captureAccept.findUnique({ where: { orgId_idempotencyKey: { orgId, idempotencyKey: key } } });
    if (first && first.requestHash !== requestHash) throw stockError('IDEMPOTENCY_KEY_REUSED');
    return first;
  }

  /** Its values are about to change with its photos; a reading nothing will finish is not waited for. */
  private async assertRead(tx: Tx, proposal: Proposal): Promise<void> {
    if (proposal.photoReading === 'reading' && !(await this.recovery.failAbandonedPhotoReading(tx, proposal.id))) {
      throw captureError('PHOTOS_BEING_READ', { proposalId: proposal.id });
    }
  }

  /** The ledger's count of the place, and the photos as proof of it. */
  private async setCount(principal: Principal, tx: Tx, acceptId: string, proposal: Proposal, capturePlaceId: string, intoPlaceId: string, countedQuantity: number) {
    const productId = proposal.productId!;
    const placeIds = await this.placesHere(tx, capturePlaceId, proposal);
    const done = await this.movements.count(
      principal,
      { productId, placeIds, intoPlaceId, countedQuantity },
      { key: movementKey('capture', proposal.id, acceptId), via: 'capture' },
      tx,
    );
    return done.movement.id;
  }

  /** The new photos join what is already here: the product, and the asset too when just one is here. */
  private async keepPhotos(principal: Principal, tx: Tx, proposal: Proposal, productId: string, capturePlaceId: string) {
    const here = await this.placesHere(tx, capturePlaceId, proposal);
    const assets = (await this.assets.ofProduct(tx, productId)).filter(
      (asset) => !asset.archivedAt && asset.placeId && here.includes(asset.placeId),
    );
    const targets: Target[] = [{ productId }, ...(assets.length === 1 ? [{ assetId: assets[0]!.id }] : [])];
    return this.linkPhotos(principal, tx, proposal, targets);
  }

  /** The places "already here" looks in for this proposal. */
  private async placesHere(tx: Tx, capturePlaceId: string, proposal: Proposal): Promise<string[]> {
    const branches = await this.places.branches(tx, [capturePlaceId, ...(proposal.placeId ? [proposal.placeId] : [])]);
    const branchOf = (id: string) => branches.get(id) ?? new Set<string>();
    return [...branchOf(scopeOf(capturePlaceId, proposal.placeId, branchOf))];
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
        await this.unrecord(principal, tx, sessionId, items);
        for (const item of [...items].reverse()) {
          if (item.action === 'another') {
            await tx.proposal.updateMany({
              where: { id: item.proposalId, anotherOfProductId: item.productId },
              data: { anotherOfProductId: null },
            });
          }
          // One proposal may have moved several things: each reversal is its own.
          const of = item.action === 'bought_here' && item.movementId ? item.movementId : item.proposalId;
          await this.items.takeBack(principal, item, { key: movementKey('cap-undo', of, acceptId), via: 'capture' }, tx);
        }
        await tx.captureAccept.update({ where: { id: acceptId }, data: { undoneAt: new Date() } });
        const proposals = await tx.proposal.findMany({
          where: { acceptId, status: { in: ['accepted', 'rejected'] } },
          select: { id: true, status: true, question: true },
        });
        for (const proposal of proposals) {
          const status = transition(proposal, 'undo');
          await tx.proposal.update({
            where: { id: proposal.id },
            data: {
              // What was still being asked when it was closed is asked again.
              status: proposal.question ? transition({ id: proposal.id, status }, 'ask') : status,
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

  /** What an accept of a document put on a purchase goes too: the whole of it when that accept made it. */
  private async unrecord(principal: Principal, tx: Tx, sessionId: string, items: Made[]): Promise<void> {
    const purchase = items.find((item) => item.purchase)?.purchase;
    if (!purchase) return;
    if (!purchase.created) {
      await this.purchases.removeLines(principal, purchase.id, items.flatMap((item) => item.purchase?.lineIds ?? []), tx);
      return;
    }
    // Gone already (deleted on its own screen): what was asked is done.
    await this.purchases.remove(principal, purchase.id, tx).catch((error) => {
      if (!(error instanceof NotFoundException)) throw error;
    });
    const { invoice } = await tx.captureSession.findUniqueOrThrow({ where: { id: sessionId }, select: { invoice: true } });
    const { purchaseId: _, ...kept } = storedInvoice(invoice);
    await tx.captureSession.update({ where: { id: sessionId }, data: { invoice: kept } });
  }

  /** One proposal into one product (new or known) with its stock or assets, and the photo as evidence. */
  async add(
    principal: Principal,
    tx: Tx,
    acceptId: string,
    proposal: Proposal,
    placeId: string | null,
    kind: 'stock' | 'asset',
  ): Promise<Made> {
    const lookup = proposal.lookupId && !proposal.productId ? await tx.itemLookup.findUnique({ where: { id: proposal.lookupId } }) : null;
    const web = lookup ? withWeb(proposal, lookup) : null;
    const values = web?.proposal ?? proposal;
    const suggested = untouched(values);
    // What a person ticked over their own value, they said.
    for (const field of web?.chosen ?? []) suggested.delete(field);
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
          name: values.name,
          description: values.description,
          looks: values.looks,
          usedFor: values.usedFor,
          alsoCalled: values.alsoCalled,
          labelText: values.labelText,
          brand: values.brand,
          model: values.model,
          categoryId: values.categoryId,
          attributes: values.attributes as Attributes,
          extraDetails: values.extraDetails as Array<{ label: string; value: string }>,
        },
        tx,
        // A line of a document: what is only likely is a suggestion, the rest was read.
        proposal.line ? { suggested: new Set((proposal.line as unknown as LineData).likely), source: 'read' } : { suggested },
      );
      productId = created.id;
      if (web?.urls.size) {
        await this.products.linkFromWeb(tx, { orgId: lookup!.orgId, userId: principal.userId }, productId, web.urls);
      }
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

    const targets: Target[] = [
      ...(kind === 'stock' || createdProduct ? [{ productId }] : []),
      ...assetIds.map((assetId) => ({ assetId })),
      ...(movementId ? [{ movementId }] : []),
    ];
    const links = await this.linkPhotos(principal, tx, proposal, targets);
    return { proposalId: proposal.id, productId, lotId, assetIds, movementId, createdProduct, ...links };
  }

  /** Every photo of it, the main one first, then the photo of its label, as proof of each target. */
  private async linkPhotos(principal: Principal, tx: Tx, proposal: Proposal, targets: readonly Target[]) {
    const main = (photo: { photoId: string }) => Number(photo.photoId === proposal.photoId);
    const page = (proposal.line as unknown as LineData | null)?.page ?? undefined;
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
      for (const target of targets) {
        const made = await this.evidence.linkOnce(principal, proof.evidenceId, { ...target, region: proof.region, page }, tx);
        (made.created ? linkIds : usedLinkIds).push(made.link.id);
      }
    }
    return { linkIds, usedLinkIds };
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
}
