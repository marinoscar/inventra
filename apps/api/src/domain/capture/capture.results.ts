import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { PrismaService } from '../../prisma/prisma.service';
import { randomUUID } from 'node:crypto';

import { toDate } from '../catalog/catalog.scope';
import { CaptureMatching } from './capture.matching';
import { LIMITS, lockSession } from './capture.scope';
import { MAX_PROPOSALS, newProposalSchema, type CaptureSubject, type NewProposal } from './capture.schemas';
import type { PlaceResult } from './place.map';

/** Which model answered and what it cost. */
export interface AiUsage {
  model?: string | null;
  costUsd?: number | null;
}

/** A capture still waiting to be looked at. */
export interface PendingCapture {
  userId: string | null;
  subject: CaptureSubject;
  photos: Array<{ id: string; evidenceId: string; position: number }>;
}

/**
 * How identification (#33) hands back what it found. Both write only while the
 * capture is `processing`, so running a job again never doubles its proposals.
 * Called from a job, so the household is the job's, not a person's.
 */
@Injectable()
export class CaptureResults {
  constructor(
    private readonly prisma: PrismaService,
    private readonly matching: CaptureMatching,
  ) {}

  /** The capture to look at; null when it is gone or already finished. */
  pending(orgId: string, sessionId: string): Promise<PendingCapture | null> {
    return this.prisma.runInOrg(orgId, async (tx) => {
      const found = await tx.captureSession.findFirst({
        where: { id: sessionId, status: 'processing' },
        select: {
          userId: true,
          subject: true,
          photos: { where: { isLabel: false }, select: { id: true, evidenceId: true, position: true }, orderBy: { position: 'asc' } },
        },
      });
      return found && { ...found, subject: found.subject as CaptureSubject };
    });
  }

  /** When a screen last asked for it while it was processing. */
  async watchedAt(orgId: string, sessionId: string): Promise<Date | null> {
    const session = await this.prisma.runInOrg(orgId, (tx) =>
      tx.captureSession.findUnique({ where: { id: sessionId }, select: { watchedAt: true } }),
    );
    return session?.watchedAt ?? null;
  }

  /** Saves the proposals, matched to what the household has, and makes the capture `ready`. False: it was not processing. */
  async ready(
    orgId: string,
    sessionId: string,
    found: readonly NewProposal[],
    usage: AiUsage = {},
    suggestedPurpose: 'items' | 'place' | null = null,
  ): Promise<boolean> {
    const proposals = newProposalSchema.array().max(MAX_PROPOSALS).parse(found);
    return this.finish(orgId, sessionId, { status: 'ready', suggestedPurpose, ...usage }, async (tx) => {
      const rows = proposals.map(({ photos, ...proposal }) => {
        const all = photos.length || !proposal.photoId ? photos : [{ photoId: proposal.photoId, box: proposal.box }];
        return { ...proposal, id: randomUUID(), photos: all };
      });
      await tx.proposal.createMany({
        data: rows.map(({ question, box, expiresOn, photos: _photos, ...proposal }, index) => ({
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
      await tx.proposalPhoto.createMany({
        data: rows.flatMap((row) =>
          row.photos.map(({ photoId, box }, index) => ({
            orgId,
            proposalId: row.id,
            photoId,
            position: index + 1,
            box: box ?? Prisma.DbNull,
          })),
        ),
      });
      await this.matching.run(tx, { sessionId });
    });
  }

  /** Saves what was seen of a place (null: the photos do not show one) and makes the capture `ready`. */
  place(orgId: string, sessionId: string, found: PlaceResult | null, usage: AiUsage = {}): Promise<boolean> {
    return this.finish(orgId, sessionId, {
      status: 'ready',
      placeResult: (found as Prisma.InputJsonValue | null) ?? Prisma.DbNull,
      suggestedPurpose: found ? 'place' : 'items',
      ...usage,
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
    }, LIMITS);
  }
}
