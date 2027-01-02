import { Injectable, Optional } from '@nestjs/common';
import { MAX_GROUP_PROPOSALS, MAX_PROPOSALS } from '@app/shared';
import { JobsService } from '@marinoscar/platform-api/jobs';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';

import { PrismaService } from '../../prisma/prisma.service';
import { toDate } from '../catalog/catalog.scope';
import { enqueueInvoice } from './invoice.queue';
import { partsOf, storedInvoice, type PartPlan, type PartResult, type ReadLine } from './invoice.map';
import { recordUsage, type AiUsage } from './capture.ai';
import { CaptureMatching } from './capture.matching';
import { ItemLookupService } from './lookup.service';
import { LIMITS, lockSession, settleSession, type Settled } from './capture.scope';
import { newProposalSchema, type CapturePurpose, type CaptureSubject, type NewProposal, type ParsedProposal } from './capture.schemas';
import { mergeAcrossGroups } from './group-merge';
import { PENDING_GROUP_STATUSES, positionOf } from './group-state';
import { withoutLostPhotos } from './identify.map';
import type { PlaceResult } from './place.map';

type Tx = Prisma.TransactionClient;
type Photo = { id: string; evidenceId: string; position: number };

/** A place capture still waiting to be looked at. */
export interface PendingCapture {
  userId: string | null;
  photos: Photo[];
}

/** A group of photos to look at. */
export interface PendingGroup {
  id: string;
  userId: string | null;
  subject: CaptureSubject;
  photos: Photo[];
}

const PHOTOS = {
  where: { isLabel: false },
  select: { id: true, evidenceId: true, position: true },
  orderBy: { position: 'asc' },
} satisfies Prisma.CapturePhotoFindManyArgs;

/** The shop as another part of the document read it: a later page seldom names it. */
async function sellerOf(tx: Tx, sessionId: string): Promise<string | null> {
  const groups = await tx.captureGroup.findMany({ where: { sessionId }, select: { result: true }, orderBy: { position: 'asc' } });
  return groups.map((group) => (group.result as PartResult | null)?.header.seller).find(Boolean) ?? null;
}

/**
 * How identification (#33) hands back what it found. A group, and a place, is
 * written only while it still waits, so running a job again never doubles its
 * proposals. Called from a job, so the household is the job's, not a person's.
 * A job that names no group, queued before groups, takes the first that waits.
 */
@Injectable()
export class CaptureResults {
  constructor(
    private readonly prisma: PrismaService,
    private readonly matching: CaptureMatching,
    private readonly jobs: JobsService,
    @Optional() private readonly lookups?: ItemLookupService,
  ) {}

  /** The group to look at, now `working`; null when it is gone or already read. */
  claim(orgId: string, sessionId: string, groupId?: string): Promise<PendingGroup | null> {
    return this.inCapture(orgId, sessionId, async (tx) => {
      const group = await this.waitingGroup(tx, sessionId, groupId);
      if (!group) return null;
      const { subject, userId } = await tx.captureSession.findUniqueOrThrow({ where: { id: sessionId }, select: { subject: true, userId: true } });
      await tx.captureGroup.update({ where: { id: group.id }, data: { status: 'working' } });
      const photos = await tx.capturePhoto.findMany({ ...PHOTOS, where: { ...PHOTOS.where, groupId: group.id } });
      return { id: group.id, userId, subject: subject as CaptureSubject, photos };
    });
  }

  /**
   * Saves what one group found: merged with what the other groups found, matched
   * to what the household has, and the group `done`. Null: it was not waiting.
   */
  async ready(
    orgId: string,
    sessionId: string,
    found: readonly NewProposal[],
    usage: AiUsage = {},
    suggestedPurpose: CapturePurpose | null = null,
    groupId?: string,
  ): Promise<Settled | null> {
    const proposals = newProposalSchema.array().max(MAX_GROUP_PROPOSALS).parse(found);
    const lookUp = this.lookups ? await this.lookups.automatic(orgId) : false;
    return this.finishGroup(orgId, sessionId, groupId, usage, async (tx, group) => {
      const dropped = await this.save(tx, orgId, sessionId, group, proposals);
      await mergeAcrossGroups(tx, sessionId, group.id);
      await this.matching.run(tx, { sessionId, groupId: group.id });
      // Only enqueued here: the review never waits for the web.
      if (lookUp) {
        const ids = await tx.proposal.findMany({ where: { sessionId, groupId: group.id }, select: { id: true } });
        await this.lookups!.forProposals(tx, orgId, sessionId, { ids: ids.map((each) => each.id) });
      }
      // A place only when every group saw one.
      if (suggestedPurpose) {
        await tx.captureSession.updateMany({
          where: { id: sessionId, ...(suggestedPurpose === 'place' ? { suggestedPurpose: null } : {}), ...(suggestedPurpose === 'items' ? { NOT: { suggestedPurpose: 'invoice' } } : {}) },
          data: { suggestedPurpose },
        });
      }
      return { status: 'done', dropped };
    });
  }

  /** A part of a document, claimed to be read; null when it is gone or already read. */
  claimPart(orgId: string, sessionId: string, groupId: string): Promise<{ userId: string | null; part: PartPlan; evidence: Map<string, string> } | null> {
    return this.inCapture(orgId, sessionId, async (tx) => {
      const group = await this.waitingGroup(tx, sessionId, groupId);
      if (!group) return null;
      const { userId } = await tx.captureSession.findUniqueOrThrow({ where: { id: sessionId }, select: { userId: true } });
      const { part } = await tx.captureGroup.update({ where: { id: group.id }, data: { status: 'working' }, select: { part: true } });
      const photos = await tx.capturePhoto.findMany({ where: { sessionId }, select: { id: true, evidenceId: true } });
      return { userId, part: part as unknown as PartPlan, evidence: new Map(photos.map((photo) => [photo.id, photo.evidenceId])) };
    });
  }

  /** Saves what one part of a document says: its lines as proposals, matched, and the group `done`. */
  async readyLines(orgId: string, sessionId: string, groupId: string, result: PartResult, lines: ReadLine[], usage: AiUsage): Promise<Settled | null> {
    const lookUp = this.lookups ? await this.lookups.automatic(orgId) : false;
    return this.finishGroup(orgId, sessionId, groupId, usage, async (tx, group) => {
      const room = Math.max(0, MAX_PROPOSALS - (await tx.proposal.count({ where: { sessionId } })));
      const rows = lines.slice(0, room).map(({ proposal, line }) => ({ ...newProposalSchema.parse(proposal), line, id: randomUUID() }));
      await tx.proposal.createMany({
        data: rows.map(({ question, box, expiresOn, photos: _photos, line, ...proposal }, index) => ({
          ...proposal,
          orgId,
          sessionId,
          groupId: group.id,
          position: (group.position - 1) * MAX_PROPOSALS + index + 1,
          status: question ? 'needs_answer' : 'ready',
          question: question ?? Prisma.DbNull,
          box: box ?? Prisma.DbNull,
          expiresOn: toDate(expiresOn),
          line: line as unknown as Prisma.InputJsonValue,
        })),
      });
      await tx.proposalPhoto.createMany({
        data: rows.map((row) => ({ orgId, proposalId: row.id, photoId: row.line.photoId, position: 1, box: row.box ?? Prisma.DbNull })),
      });
      if (rows.length) await this.matching.run(tx, { id: { in: rows.map((row) => row.id) } }, { ask: false });
      // A thing is looked up with its printed line and the shop; a service or a gift card is not.
      const things = rows.filter((row) => row.line.kind === 'item');
      if (lookUp && things.length) {
        const shop = result.header.seller ?? (await sellerOf(tx, sessionId));
        await this.lookups!.forProposals(tx, orgId, sessionId, {
          ids: things.map((row) => row.id),
          lines: new Map(things.map((row) => [row.id, { line: row.line.text, shop }])),
        });
      }
      return { status: 'done', dropped: lines.length - rows.length, result: result as unknown as Prisma.InputJsonValue };
    });
  }

  /** The first look said the pictures are a receipt or an order: read them as one. */
  readAsDocument(orgId: string, sessionId: string): Promise<boolean | null> {
    return this.inCapture(orgId, sessionId, async (tx) => {
      const session = await tx.captureSession.findUniqueOrThrow({ where: { id: sessionId }, select: { purpose: true, invoice: true } });
      if (session.purpose !== 'items') return false;
      const photos = await tx.capturePhoto.findMany({ ...PHOTOS, where: { sessionId, isLabel: false } });
      const parts = partsOf(photos.map((photo) => ({ photoId: photo.id, pages: null })));
      await tx.captureGroup.deleteMany({ where: { sessionId } });
      await tx.captureSession.update({
        where: { id: sessionId },
        data: { purpose: 'invoice', status: 'processing', finishedAt: null, ...(storedInvoice(session.invoice).keepPlace ? {} : { placeId: null }) },
      });
      for (const [index, part] of parts.entries()) {
        const { id } = await tx.captureGroup.create({ data: { orgId, sessionId, position: index + 1, part: part as object }, select: { id: true } });
        await enqueueInvoice(this.jobs, tx, orgId, sessionId, id);
      }
      return true;
    });
  }

  /** One group could not be read; the others keep their results. */
  failGroup(orgId: string, sessionId: string, failureCode: string, groupId?: string): Promise<Settled | null> {
    return this.finishGroup(orgId, sessionId, groupId, {}, async () => ({ status: 'failed', failureCode }));
  }

  /** The place capture to look at; null when it is gone or already finished. */
  pending(orgId: string, sessionId: string): Promise<PendingCapture | null> {
    return this.prisma.runInOrg(orgId, (tx) =>
      tx.captureSession.findFirst({ where: { id: sessionId, status: 'processing' }, select: { userId: true, photos: PHOTOS } }),
    );
  }

  /** When a screen last asked for it while it was processing. */
  async watchedAt(orgId: string, sessionId: string): Promise<Date | null> {
    const session = await this.prisma.runInOrg(orgId, (tx) =>
      tx.captureSession.findUnique({ where: { id: sessionId }, select: { watchedAt: true } }),
    );
    return session?.watchedAt ?? null;
  }

  /** Saves what was seen of a place (null: the photos do not show one) and makes the capture `ready`. */
  place(orgId: string, sessionId: string, found: PlaceResult | null, usage: AiUsage = {}): Promise<boolean> {
    return this.finishPlace(orgId, sessionId, usage, {
      status: 'ready',
      placeResult: (found as Prisma.InputJsonValue | null) ?? Prisma.DbNull,
      suggestedPurpose: found ? 'place' : 'items',
    });
  }

  /** Marks a place capture `failed` with a code the screens put into words. */
  fail(orgId: string, sessionId: string, failureCode: string): Promise<boolean> {
    return this.finishPlace(orgId, sessionId, {}, { status: 'failed', failureCode });
  }

  private async finishPlace(
    orgId: string,
    sessionId: string,
    usage: AiUsage,
    data: Prisma.CaptureSessionUpdateManyMutationInput,
  ): Promise<boolean> {
    const done = await this.inCapture(orgId, sessionId, async (tx) => {
      await recordUsage(tx, sessionId, usage);
      const { count } = await tx.captureSession.updateMany({
        where: { id: sessionId, status: 'processing' },
        data: { ...data, finishedAt: new Date() },
      });
      return count > 0;
    });
    return done ?? false;
  }

  private finishGroup(
    orgId: string,
    sessionId: string,
    groupId: string | undefined,
    usage: AiUsage,
    write: (tx: Tx, group: { id: string; position: number }) => Promise<Prisma.CaptureGroupUpdateInput>,
  ): Promise<Settled | null> {
    return this.inCapture(orgId, sessionId, async (tx) => {
      // The model was paid for, whether or not the answer is still wanted.
      await recordUsage(tx, sessionId, usage);
      const group = await this.waitingGroup(tx, sessionId, groupId);
      if (!group) return null;
      const data = await write(tx, group);
      await tx.captureGroup.update({ where: { id: group.id }, data: { ...data, model: usage.model, costUsd: usage.costUsd } });
      return settleSession(tx, sessionId);
    });
  }

  /** In one transaction with the capture locked; null when the capture is gone. */
  private inCapture<T>(orgId: string, sessionId: string, work: (tx: Tx) => Promise<T>): Promise<T | null> {
    return this.prisma.runInOrg(
      orgId,
      async (tx) => {
        if (!(await tx.captureSession.count({ where: { id: sessionId } }))) return null;
        await lockSession(tx, sessionId);
        return work(tx);
      },
      LIMITS,
    );
  }

  private waitingGroup(tx: Tx, sessionId: string, id: string | undefined) {
    return tx.captureGroup.findFirst({
      where: { id, sessionId, status: { in: PENDING_GROUP_STATUSES }, session: { purpose: { in: ['items', 'invoice'] } } },
      orderBy: { position: 'asc' },
      select: { id: true, position: true },
    });
  }

  /** Writes a group's proposals in its own numbers. The number left out over the capture's limit. */
  private async save(
    tx: Tx,
    orgId: string,
    sessionId: string,
    group: { id: string; position: number },
    proposals: readonly ParsedProposal[],
  ): Promise<number> {
    // A photo deleted while it was being read takes what was seen only in it.
    const photos = await tx.capturePhoto.findMany({ where: { sessionId }, select: { id: true } });
    const kept = new Set(photos.map((photo) => photo.id));
    const seen = proposals.flatMap((proposal) => withoutLostPhotos(proposal, kept) ?? []);
    const room = Math.max(0, MAX_PROPOSALS - (await tx.proposal.count({ where: { sessionId } })));
    const rows = seen.slice(0, room).map(({ photos: shown, ...proposal }) => {
      const all = shown.length || !proposal.photoId ? shown : [{ photoId: proposal.photoId, box: proposal.box }];
      return { ...proposal, id: randomUUID(), photos: all };
    });
    await tx.proposal.createMany({
      data: rows.map(({ question, box, expiresOn, photos: _photos, ...proposal }, index) => ({
        ...proposal,
        orgId,
        sessionId,
        groupId: group.id,
        position: positionOf(group.position, index),
        status: question ? 'needs_answer' : 'ready',
        question: question ?? Prisma.DbNull,
        box: box ?? Prisma.DbNull,
        expiresOn: toDate(expiresOn),
      })),
    });
    await tx.proposalPhoto.createMany({
      data: rows.flatMap((row) =>
        row.photos.map(({ photoId, box }, index) => ({ orgId, proposalId: row.id, photoId, position: index + 1, box: box ?? Prisma.DbNull })),
      ),
    });
    return seen.length - rows.length;
  }
}
