import { Injectable } from '@nestjs/common';
import type { Attributes } from '@app/shared';
import { Prisma } from '@prisma/client';

import { AssetsService } from '../catalog/assets.service';
import { ProductsService } from '../catalog/products.service';
import { EvidenceService } from '../evidence/evidence.service';
import { transition } from './capture.errors';
import type { Match, Question } from './capture.schemas';
import { isMatchQuestion, matchQuestion, matchThing, proposedProduct, thingKey, type Box, type MatchSubject } from './matcher';
import { OPEN_STATUSES } from './proposal-state';

type Tx = Prisma.TransactionClient;
/** The database's clock and this process's need not agree to the second. */
const CLOCK_SLACK_MS = 60_000;
type Row = Prisma.ProposalGetPayload<object>;

/** With the stored photos of each proposal, which matching reads. */
const SEEN = { photos: { select: { box: true, photo: { select: { evidenceId: true } } } } } satisfies Prisma.ProposalInclude;
type SeenRow = Prisma.ProposalGetPayload<{ include: typeof SEEN }>;

const subjectOf = (row: Row & { photos?: SeenRow['photos'] }): MatchSubject => ({
  ...row,
  attributes: row.attributes as Attributes,
  extraDetails: row.extraDetails as Array<{ label: string; value: string }>,
  seenOn: row.photos?.map((each) => ({ evidenceId: each.photo.evidenceId, box: each.box as Box | null })) ?? [],
});

const pointsAt = (row: Row): string[] => [
  ...(row.productId ? [row.productId] : []),
  ...((row.match as Match | null)?.candidates ?? []).map((candidate) => candidate.productId),
];

/**
 * Matches proposals to the household's products (`matcher.ts` decides) and
 * remembers what somebody said is different. It runs inside the caller's
 * transaction, with the capture locked.
 */
@Injectable()
export class CaptureMatching {
  constructor(
    private readonly products: ProductsService,
    private readonly assets: AssetsService,
    private readonly evidence: EvidenceService,
  ) {}

  /** The household's products, each with which of these photos are already proof of it. */
  private async candidates(tx: Tx, rows: readonly SeenRow[]) {
    const evidenceIds = [...new Set(rows.flatMap((row) => row.photos.map((each) => each.photo.evidenceId)))];
    const links = evidenceIds.length ? await this.evidence.itemsShownBy(tx, evidenceIds) : [];
    const assetIds = links.flatMap((link) => link.assetId ?? []);
    const ofAsset = assetIds.length ? await this.assets.productsOf(tx, assetIds) : new Map<string, string>();
    const shown = new Map<string, Map<string, Array<Box | null>>>();
    for (const link of links) {
      const productId = link.productId ?? ofAsset.get(link.assetId!);
      if (!productId) continue;
      const photos = shown.get(productId) ?? new Map<string, Array<Box | null>>();
      photos.set(link.evidenceId, [...(photos.get(link.evidenceId) ?? []), link.region as Box | null]);
      shown.set(productId, photos);
    }
    return (await this.products.matchCandidates(tx)).map((product) => ({ ...product, shownIn: shown.get(product.id) }));
  }

  private rejections(tx: Tx, rows: readonly SeenRow[]) {
    return tx.matchRejection.findMany({
      where: { OR: [{ proposalId: { in: rows.map((row) => row.id) } }, { thingKey: { in: rows.map((row) => thingKey(subjectOf(row))) } }] },
    });
  }

  private match(row: SeenRow, candidates: Awaited<ReturnType<CaptureMatching['candidates']>>, rejections: Awaited<ReturnType<CaptureMatching['rejections']>>) {
    const subject = subjectOf(row);
    const key = thingKey(subject);
    const rejected = new Set(rejections.filter((each) => each.proposalId === row.id || each.thingKey === key).map((each) => each.productId));
    return matchThing(subject, candidates, rejected);
  }

  /**
   * The open proposals matched to nothing that something added since now fits,
   * or would raise a question about (someone else added it, or the same photos
   * were accepted before). They are to be matched again with `run`. A person's
   * choice is left alone. Nothing is compared while the catalog is as it was
   * when they were found. Constant queries, whatever the number of proposals.
   */
  async behind(tx: Tx, where: Prisma.ProposalWhereInput): Promise<Array<{ id: string; sessionId: string }>> {
    const rows = (
      await tx.proposal.findMany({ where: { AND: [where, { status: { in: [...OPEN_STATUSES] }, productId: null }] }, include: SEEN })
    ).filter((row) => !row.editedFields.includes('productId') && !isMatchQuestion(row.question as Question | null));
    if (rows.length === 0) return [];
    // A question that was waiting for another one to be answered can be asked without anything new.
    const waiting = rows.some((row) => !row.question && row.match && matchQuestion(row.match as Match));
    if (!waiting && !(await this.changedSince(tx, new Date(Math.min(...rows.map((row) => row.createdAt.getTime())) - CLOCK_SLACK_MS)))) {
      return [];
    }
    const candidates = await this.candidates(tx, rows);
    const rejections = await this.rejections(tx, rows);
    return rows
      .filter((row) => {
        const match = this.match(row, candidates, rejections);
        return proposedProduct(match) !== null || (!row.question && matchQuestion(match) !== null);
      })
      .map(({ id, sessionId }) => ({ id, sessionId }));
  }

  private async changedSince(tx: Tx, since: Date): Promise<boolean> {
    return (await this.products.changedSince(tx, since)) || (await this.evidence.linkedSince(tx, since));
  }

  /** `behind`, matched again. The captures must be locked. */
  async catchUp(tx: Tx, where: Prisma.ProposalWhereInput): Promise<void> {
    const ids = (await this.behind(tx, where)).map((row) => row.id);
    if (ids.length) await this.run(tx, { id: { in: ids } });
  }

  /**
   * Writes `match` on the open proposals, the product when exactly one fits (never
   * over the person's own choice), and the question when several do.
   */
  async run(tx: Tx, where: Prisma.ProposalWhereInput, { ask = true }: { ask?: boolean } = {}): Promise<void> {
    const rows = await tx.proposal.findMany({ where: { ...where, status: { in: [...OPEN_STATUSES] } }, include: SEEN, orderBy: { position: 'asc' } });
    if (rows.length === 0) return;
    const candidates = await this.candidates(tx, rows);
    const rejections = await this.rejections(tx, rows);

    for (const row of rows) {
      const match = this.match(row, candidates, rejections);
      const chosen = row.editedFields.includes('productId');
      const asked = row.question as Question | null;
      const data: Prisma.ProposalUncheckedUpdateInput = { match };
      if (!chosen) data.productId = proposedProduct(match);
      // One question at a time: what identification asked comes first.
      if (!asked || isMatchQuestion(asked)) {
        const question = chosen || !ask ? null : matchQuestion(match);
        if (question) {
          data.question = question;
          data.status = transition(row, 'ask');
        } else if (asked) {
          data.question = Prisma.DbNull;
          data.status = transition(row, 'withdraw');
        }
      }
      await tx.proposal.update({ where: { id: row.id }, data });
    }
  }

  /** The proposals among these that point at, or offer, an archived product. */
  private async archivedAmong(tx: Tx, rows: readonly Row[]) {
    const ids = [...new Set(rows.flatMap(pointsAt))];
    const products = ids.length ? await this.products.brief(tx, ids) : [];
    const archived = new Set(products.filter((product) => product.archivedAt).map(({ id }) => id));
    return { archived, stale: rows.filter((row) => pointsAt(row).some((id) => archived.has(id))) };
  }

  /** The captures with a proposal among these that needs `rematchArchived`: one read for a whole list. */
  async staleSessions(tx: Tx, rows: readonly Row[]): Promise<ReadonlySet<string>> {
    return new Set((await this.archivedAmong(tx, rows)).stale.map((row) => row.sessionId));
  }

  /**
   * Matches again the open proposals that point at, or offer, a product that has
   * been archived since, so that it never stops an accept. A choice of that
   * product is forgotten. With `ask` false no question is raised: one fitting
   * product, else a new one. True: something was matched again.
   */
  async rematchArchived(tx: Tx, where: Prisma.ProposalWhereInput, options: { ask?: boolean } = {}): Promise<boolean> {
    const rows = await tx.proposal.findMany({ where: { AND: [where, { status: { in: [...OPEN_STATUSES] } }] } });
    const { archived, stale } = await this.archivedAmong(tx, rows);
    for (const row of stale) {
      if (!row.productId || !archived.has(row.productId)) continue;
      await tx.proposal.update({
        where: { id: row.id },
        data: { productId: null, editedFields: row.editedFields.filter((field) => field !== 'productId') },
      });
    }
    if (stale.length) await this.run(tx, { id: { in: stale.map((row) => row.id) } }, options);
    return stale.length > 0;
  }

  /**
   * "It is different": none of these products is offered for this proposal, or
   * for a thing named like this, again.
   */
  async reject(tx: Tx, orgId: string, userId: string, productIds: readonly string[], ...rows: Row[]): Promise<void> {
    const keys = [...new Set(rows.map((row) => thingKey(subjectOf(row))))];
    await tx.matchRejection.createMany({
      data: keys.flatMap((key) =>
        productIds.map((productId) => ({ orgId, productId, proposalId: rows[0]!.id, thingKey: key, createdByUserId: userId })),
      ),
      skipDuplicates: true,
    });
  }
}
