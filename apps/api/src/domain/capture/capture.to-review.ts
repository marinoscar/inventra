import { Injectable } from '@nestjs/common';
import type { Principal } from '@marinoscar/platform-api/core';
import type { Prisma } from '@prisma/client';

import { PrismaService } from '../../prisma/prisma.service';
import { inHousehold } from '../catalog/catalog.scope';
import { EvidenceService } from '../evidence/evidence.service';
import { PlacesService } from '../places/places.service';
import { CaptureMatching } from './capture.matching';
import { CapturePresence } from './capture.presence';
import { CaptureRecovery } from './capture.recovery';
import { REVIEW_SECTIONS, type ReviewSection, type ToReviewItem, type ToReviewQuery } from './capture.schemas';
import { LIMITS, lockSession } from './capture.scope';
import { SECTIONS } from './capture.sections';
import { progressOf } from './group-state';
import { OPEN_STATUSES } from './proposal-state';

type Tx = Prisma.TransactionClient;

const SESSION = { id: true, purpose: true, subject: true, status: true, failureCode: true, placeId: true, createdAt: true } satisfies Prisma.CaptureSessionSelect;
type Session = Prisma.CaptureSessionGetPayload<{ select: typeof SESSION }> & { section: ReviewSection };

/**
 * The open batches, one entry each: ready, then still working, then those that
 * need a hand; the newest first. A page takes the same few queries whatever is
 * on it.
 */
@Injectable()
export class CaptureToReview {
  constructor(
    private readonly prisma: PrismaService,
    private readonly places: PlacesService,
    private readonly recovery: CaptureRecovery,
    private readonly evidence: EvidenceService,
    private readonly matching: CaptureMatching,
    private readonly presence: CapturePresence,
  ) {}

  async list(principal: Principal, query: ToReviewQuery) {
    const read = await inHousehold(
      this.prisma,
      principal,
      async (tx) => {
        let found = await this.page(tx, query);
        // One whose job is gone is failed before it is shown, and then belongs elsewhere.
        if (await this.repair(tx, found.sessions)) found = await this.page(tx, query);
        await this.catchUp(tx, found.sessions);
        return { ...found, ...(await this.details(tx, found.sessions)) };
      },
      undefined,
      LIMITS,
    );
    const covers = read.sessions.flatMap((session) => read.photos.get(session.id)?.[0]?.evidenceId ?? []);
    // Outside the transaction: signing links reads the store.
    const pictures = await this.evidence.describe(principal, covers);

    const items: ToReviewItem[] = read.sessions.map((session) => {
      const photos = read.photos.get(session.id) ?? [];
      const groups = session.purpose === 'items' ? (read.groups.get(session.id) ?? []) : [];
      const counts = read.counts.get(session.id) ?? {};
      const count = (status: string) => counts[status] ?? 0;
      const total = Object.values(counts).reduce((sum, each) => sum + each, 0);
      const photosIn = (groupId: string) => photos.filter((photo) => photo.groupId === groupId).length;
      const failedGroups = groups.filter((group) => group.status === 'failed');
      const failed =
        session.section !== 'needs_hand'
          ? null
          : failedGroups.length
            ? { photos: failedGroups.reduce((sum, group) => sum + photosIn(group.id), 0), code: failedGroups[0]!.failureCode }
            : { photos: photos.length, code: session.failureCode };
      const here = read.alreadyHere.get(session.id) ?? [];
      return {
        id: session.id,
        section: session.section,
        purpose: session.purpose as ToReviewItem['purpose'],
        subject: session.subject as ToReviewItem['subject'],
        createdAt: session.createdAt.toISOString(),
        place: (session.placeId && read.places.get(session.placeId)) || null,
        photoCount: photos.length,
        cover: pictures.get(photos[0]?.evidenceId ?? '')?.picture ?? null,
        title: read.titles.get(session.id) ?? null,
        counts: {
          total,
          open: OPEN_STATUSES.reduce((sum, status) => sum + count(status), 0),
          ready: count('ready') - here.filter((status) => status === 'ready').length,
          alreadyHere: here.length,
          questions: count('needs_answer'),
          accepted: count('accepted'),
        },
        progress: progressOf(groups.map((group) => ({ status: group.status, photos: photosIn(group.id) })), total),
        failed,
        waiting: session.status === 'processing' && groups.length > 0 && groups.every((group) => group.status === 'waiting'),
      };
    });
    const { page, pageSize } = query;
    return { items, total: read.total, page, pageSize, totalPages: Math.ceil(read.total / pageSize), readyCount: read.readyCount };
  }

  /** The page over the three sections in order, as if they were one list. */
  private async page(tx: Tx, { page, pageSize, placeId }: ToReviewQuery) {
    const where = (section: ReviewSection): Prisma.CaptureSessionWhereInput => ({ AND: [SECTIONS[section], { placeId }] });
    const sessions: Session[] = [];
    let skip = (page - 1) * pageSize;
    let total = 0;
    let readyCount = 0;
    for (const section of REVIEW_SECTIONS) {
      const count = await tx.captureSession.count({ where: where(section) });
      total += count;
      if (section === 'ready') readyCount = count;
      if (skip >= count) {
        skip -= count;
        continue;
      }
      if (sessions.length === pageSize) continue;
      const found = await tx.captureSession.findMany({
        where: where(section),
        select: SESSION,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take: pageSize - sessions.length,
      });
      sessions.push(...found.map((session) => ({ ...session, section })));
      skip = 0;
    }
    return { sessions, total, readyCount };
  }

  /** True when something on the page was abandoned. Only those are locked. */
  private async repair(tx: Tx, sessions: readonly Session[]): Promise<boolean> {
    const processing = sessions.filter((session) => session.status === 'processing').map((session) => session.id);
    const lost = [...(await this.recovery.abandoned(tx, processing)).keys()].sort();
    for (const id of lost) {
      await lockSession(tx, id);
      await this.recovery.failAbandonedCapture(tx, id);
    }
    return lost.length > 0;
  }

  /** As when a capture is opened, so that the numbers agree: see `CaptureReader.repair`. */
  private async catchUp(tx: Tx, sessions: readonly Session[]): Promise<void> {
    const placed = sessions.filter((session) => session.purpose === 'items' && session.placeId).map((session) => session.id);
    if (!placed.length) return;
    const behind = await this.matching.behind(tx, { sessionId: { in: placed } });
    for (const id of [...new Set(behind.map((row) => row.sessionId))].sort()) {
      await lockSession(tx, id);
      await this.matching.catchUp(tx, { sessionId: id });
    }
  }

  /** The statuses of the open proposals that are already here, per capture. */
  private async alreadyHere(tx: Tx, sessions: readonly Session[]): Promise<Map<string, string[]>> {
    const placeOf = new Map(sessions.filter((session) => session.purpose === 'items').map((session) => [session.id, session.placeId]));
    const proposals = await tx.proposal.findMany({
      where: { sessionId: { in: [...placeOf.keys()].filter((id) => placeOf.get(id)) }, status: { in: [...OPEN_STATUSES] } },
    });
    const standings = await this.presence.read(
      tx,
      proposals.map((proposal) => ({ proposal, capturePlaceId: placeOf.get(proposal.sessionId) ?? null })),
    );
    const here = proposals.filter((proposal) => standings.get(proposal.id)?.alreadyHere);
    return new Map([...bySession(here)].map(([id, rows]) => [id, rows.map((row) => row.status)]));
  }

  private async details(tx: Tx, sessions: readonly Session[]) {
    const where = { sessionId: { in: sessions.map((session) => session.id) } };
    const groups = await tx.captureGroup.findMany({ where, orderBy: { position: 'asc' }, select: { id: true, sessionId: true, status: true, failureCode: true } });
    const photos = await tx.capturePhoto.findMany({
      where: { ...where, isLabel: false },
      orderBy: { position: 'asc' },
      select: { sessionId: true, groupId: true, evidenceId: true },
    });
    const counted = await tx.proposal.groupBy({ by: ['sessionId', 'status'], where, _count: { _all: true } });
    const first = await tx.proposal.findMany({
      where,
      distinct: ['sessionId'],
      orderBy: [{ sessionId: 'asc' }, { position: 'asc' }],
      select: { sessionId: true, name: true },
    });
    const places = await this.places.locate(tx, sessions.flatMap((session) => session.placeId ?? []));

    const counts = new Map<string, Record<string, number>>();
    for (const { sessionId, status, _count } of counted) counts.set(sessionId, { ...counts.get(sessionId), [status]: _count._all });
    return {
      groups: bySession(groups),
      photos: bySession(photos),
      counts,
      titles: new Map(first.map((proposal) => [proposal.sessionId, proposal.name])),
      places,
      alreadyHere: await this.alreadyHere(tx, sessions),
    };
  }
}

function bySession<T extends { sessionId: string }>(rows: readonly T[]): Map<string, T[]> {
  const grouped = new Map<string, T[]>();
  for (const row of rows) grouped.set(row.sessionId, [...(grouped.get(row.sessionId) ?? []), row]);
  return grouped;
}
