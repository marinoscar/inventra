import { Injectable } from '@nestjs/common';
import type { Attributes } from '@app/shared';
import { Prisma } from '@prisma/client';

import { ProductsService } from '../catalog/products.service';
import { transition } from './capture.errors';
import type { Question } from './capture.schemas';
import { isMatchQuestion, matchQuestion, matchThing, proposedProduct, thingKey, type MatchSubject } from './matcher';
import { OPEN_STATUSES } from './proposal-state';

type Tx = Prisma.TransactionClient;
type Row = Prisma.ProposalGetPayload<object>;

const subjectOf = (row: Row): MatchSubject => ({
  ...row,
  attributes: row.attributes as Attributes,
  extraDetails: row.extraDetails as Array<{ label: string; value: string }>,
});

/**
 * Matches proposals to the household's products (`matcher.ts` decides) and
 * remembers what somebody said is different. It runs inside the caller's
 * transaction, with the capture locked.
 */
@Injectable()
export class CaptureMatching {
  constructor(private readonly products: ProductsService) {}

  /**
   * Writes `match` on the open proposals, the product when exactly one fits (never
   * over the person's own choice), and the question when several do.
   */
  async run(tx: Tx, where: { sessionId: string } | { id: string }): Promise<void> {
    const rows = await tx.proposal.findMany({ where: { ...where, status: { in: [...OPEN_STATUSES] } }, orderBy: { position: 'asc' } });
    if (rows.length === 0) return;
    const candidates = await this.products.matchCandidates(tx);
    const rejections = await tx.matchRejection.findMany({
      where: { OR: [{ proposalId: { in: rows.map((row) => row.id) } }, { thingKey: { in: rows.map((row) => thingKey(subjectOf(row))) } }] },
    });

    for (const row of rows) {
      const subject = subjectOf(row);
      const key = thingKey(subject);
      const rejected = new Set(
        rejections.filter((each) => each.proposalId === row.id || each.thingKey === key).map((each) => each.productId),
      );
      const match = matchThing(subject, candidates, rejected);
      const chosen = row.editedFields.includes('productId');
      const asked = row.question as Question | null;
      const data: Prisma.ProposalUncheckedUpdateInput = { match };
      if (!chosen) data.productId = proposedProduct(match);
      // One question at a time: what identification asked comes first.
      if (!asked || isMatchQuestion(asked)) {
        const question = chosen ? null : matchQuestion(match);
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
