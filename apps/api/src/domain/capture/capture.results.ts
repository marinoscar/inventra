import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { PrismaService } from '../../prisma/prisma.service';
import { toDate } from '../catalog/catalog.scope';
import { lockSession } from './capture.scope';
import { MAX_PROPOSALS, newProposalSchema, type NewProposal } from './capture.schemas';

/** Which model answered and what it cost. */
export interface AiUsage {
  model?: string | null;
  costUsd?: number | null;
}

/** A capture still waiting to be looked at. */
export interface PendingCapture {
  userId: string | null;
  photos: Array<{ id: string; evidenceId: string }>;
}

/**
 * How identification (#33) hands back what it found. Both write only while the
 * capture is `processing`, so running a job again never doubles its proposals.
 * Called from a job, so the household is the job's, not a person's.
 */
@Injectable()
export class CaptureResults {
  constructor(private readonly prisma: PrismaService) {}

  /** The capture to look at; null when it is gone or already finished. */
  pending(orgId: string, sessionId: string): Promise<PendingCapture | null> {
    return this.prisma.runInOrg(orgId, (tx) =>
      tx.captureSession.findFirst({
        where: { id: sessionId, status: 'processing' },
        select: { userId: true, photos: { select: { id: true, evidenceId: true }, orderBy: { position: 'asc' } } },
      }),
    );
  }

  /** When a screen last asked for it while it was processing. */
  async watchedAt(orgId: string, sessionId: string): Promise<Date | null> {
    const session = await this.prisma.runInOrg(orgId, (tx) =>
      tx.captureSession.findUnique({ where: { id: sessionId }, select: { watchedAt: true } }),
    );
    return session?.watchedAt ?? null;
  }

  /** Saves the proposals and makes the capture `ready`. False: it was not processing. */
  async ready(orgId: string, sessionId: string, found: readonly NewProposal[], usage: AiUsage = {}): Promise<boolean> {
    const proposals = newProposalSchema.array().max(MAX_PROPOSALS).parse(found);
    return this.finish(orgId, sessionId, { status: 'ready', ...usage }, async (tx) => {
      await tx.proposal.createMany({
        data: proposals.map(({ question, box, expiresOn, ...proposal }, index) => ({
          ...proposal,
          orgId,
          sessionId,
          position: index + 1,
          status: question ? 'needs_answer' : 'ready',
          question: question ?? Prisma.DbNull,
          box: box ?? Prisma.DbNull,
          expiresOn: toDate(expiresOn),
        })),
      });
    });
  }

  /** Marks the capture `failed` with a code the screens put into words. */
  fail(orgId: string, sessionId: string, failureCode: string, usage: AiUsage = {}): Promise<boolean> {
    return this.finish(orgId, sessionId, { status: 'failed', failureCode, ...usage });
  }

  private finish(
    orgId: string,
    sessionId: string,
    data: Prisma.CaptureSessionUpdateManyMutationInput,
    write?: (tx: Prisma.TransactionClient) => Promise<void>,
  ): Promise<boolean> {
    return this.prisma.runInOrg(orgId, async (tx) => {
      // Gone, or already finished.
      const session = await tx.captureSession.findUnique({ where: { id: sessionId }, select: { id: true } });
      if (!session) return false;
      await lockSession(tx, sessionId);
      const { count } = await tx.captureSession.updateMany({
        where: { id: sessionId, status: 'processing' },
        data: { ...data, finishedAt: new Date() },
      });
      if (count === 0) return false;
      await write?.(tx);
      return true;
    });
  }
}
