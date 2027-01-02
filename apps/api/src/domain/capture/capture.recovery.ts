import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { JOB_SETTLED_EVENT, type JobSettledEvent } from '@marinoscar/platform-api/jobs';
import type { Prisma } from '@prisma/client';

import { PrismaService } from '../../prisma/prisma.service';
import { CAPTURE_IDENTIFY_JOB, CAPTURE_LABEL_JOB, CAPTURE_PLACE_JOB } from './capture.job-types';
import { lockSession, settleSession } from './capture.scope';
import { PENDING_GROUP_STATUSES } from './group-state';

const LOOK_JOBS = [CAPTURE_IDENTIFY_JOB, CAPTURE_PLACE_JOB];
const ACTIVE = { in: ['pending', 'running'] } satisfies Prisma.EnumJobStatusFilter;

/**
 * Nothing stays `waiting`, `working`, `processing` or `reading` with no job
 * coming. A handler writes its own failures; a timeout on the last attempt, the
 * lease reaper, an admin deleting a queued job or a handler that could not even
 * write leave the record behind. It is failed when the job settles and, because
 * a deleted job settles nothing, whenever it is read, retried or changed. Each
 * group of a capture is judged by its own job.
 */
@Injectable()
export class CaptureRecovery {
  private readonly logger = new Logger(CaptureRecovery.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Of these captures, those still processing with work no job is coming for:
   * the ids of the groups left behind (none for a place). A job that names the
   * capture, as one queued before groups does, covers all of it.
   */
  async abandoned(tx: Prisma.TransactionClient, sessionIds: readonly string[]): Promise<Map<string, string[]>> {
    if (sessionIds.length === 0) return new Map();
    const sessions = await tx.captureSession.findMany({
      where: { id: { in: [...sessionIds] }, status: 'processing' },
      select: { id: true, purpose: true, groups: { where: { status: { in: PENDING_GROUP_STATUSES } }, select: { id: true } } },
    });
    const subjects = sessions.flatMap((session) => [session.id, ...session.groups.map((group) => group.id)]);
    const jobs = await tx.job.findMany({
      where: { type: { in: LOOK_JOBS }, subjectId: { in: subjects }, status: ACTIVE },
      select: { subjectId: true },
    });
    const coming = new Set(jobs.map((job) => job.subjectId));
    const lost = new Map<string, string[]>();
    for (const { id, purpose, groups } of sessions) {
      if (coming.has(id)) continue;
      const left = purpose === 'items' ? groups.filter((group) => !coming.has(group.id)).map((group) => group.id) : [];
      if (left.length || purpose !== 'items' || groups.length === 0) lost.set(id, left);
    }
    return lost;
  }

  /** The caller holds the capture's lock. True: something was abandoned and is now `failed`. */
  async failAbandonedCapture(tx: Prisma.TransactionClient, sessionId: string): Promise<boolean> {
    const lost = (await this.abandoned(tx, [sessionId])).get(sessionId);
    if (!lost) return false;
    await tx.captureGroup.updateMany({ where: { id: { in: lost } }, data: { status: 'failed', failureCode: 'IDENTIFY_FAILED' } });
    const { count } = await tx.captureSession.updateMany({
      where: { id: sessionId, status: 'processing', purpose: 'place' },
      data: { status: 'failed', failureCode: 'IDENTIFY_FAILED', finishedAt: new Date() },
    });
    if (count === 0) await settleSession(tx, sessionId);
    return true;
  }

  /** The caller holds the capture's lock. */
  async failAbandonedLabel(tx: Prisma.TransactionClient, proposalId: string): Promise<boolean> {
    if (await this.hasJob(tx, [CAPTURE_LABEL_JOB], proposalId)) return false;
    const { count } = await tx.proposal.updateMany({
      where: { id: proposalId, labelReading: 'reading' },
      data: { labelReading: 'failed' },
    });
    return count > 0;
  }

  /**
   * An item read again after its photos changed. The caller holds the capture's
   * lock. `besides`: the job that is giving up, which does not count.
   */
  async failAbandonedPhotoReading(tx: Prisma.TransactionClient, proposalId: string, besides?: string): Promise<boolean> {
    if (await this.hasJob(tx, [CAPTURE_IDENTIFY_JOB], proposalId, besides)) return false;
    const { count } = await tx.proposal.updateMany({
      where: { id: proposalId, photoReading: 'reading' },
      data: { photoReading: 'failed' },
    });
    return count > 0;
  }

  @OnEvent(JOB_SETTLED_EVENT)
  async onJobSettled({ type, succeeded, subjectId, job }: JobSettledEvent): Promise<void> {
    const label = type === CAPTURE_LABEL_JOB;
    if (succeeded || !subjectId || !job.orgId || (!label && !LOOK_JOBS.includes(type))) return;
    const rereading = type === CAPTURE_IDENTIFY_JOB && job.subjectType === 'proposal';
    // A group's job says which capture it belongs to; the others are named by it.
    const sessionId = job.subjectType === 'capture_group' ? (job.payload as { sessionId: string }).sessionId : subjectId;
    try {
      await this.prisma.runInOrg(job.orgId, async (tx) => {
        if (label) return this.failAbandonedLabel(tx, subjectId);
        if (rereading) return this.failAbandonedPhotoReading(tx, subjectId);
        await lockSession(tx, sessionId);
        return this.failAbandonedCapture(tx, sessionId);
      });
    } catch (error) {
      // The next read does it.
      this.logger.warn(`job ${job.id}: recovery failed (${error instanceof Error ? error.name : 'unknown'})`);
    }
  }

  private async hasJob(tx: Prisma.TransactionClient, types: string[], subjectId: string, besides?: string): Promise<boolean> {
    const id = besides ? { not: besides } : undefined;
    return (await tx.job.count({ where: { id, type: { in: types }, subjectId, status: ACTIVE } })) > 0;
  }
}
