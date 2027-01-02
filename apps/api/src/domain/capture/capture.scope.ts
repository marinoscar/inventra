import type { Prisma } from '@prisma/client';

import { captureNotFound } from './capture.errors';
import type { CaptureStatus } from './capture.schemas';
import { captureStatusOf } from './group-state';
import { OPEN_STATUSES } from './proposal-state';

/** How long a command of this context may wait and run: an accept writes up to 200 items. */
export const LIMITS = { maxWait: 10_000, timeout: 60_000 };

/**
 * Every change to a capture or its proposals takes this lock first, so two
 * people's changes happen one after the other. Row-level security confines the
 * row to the household: 404 for any other id.
 */
export async function lockSession(tx: Prisma.TransactionClient, id: string): Promise<void> {
  const rows = await tx.$queryRaw<unknown[]>`SELECT 1 FROM capture_sessions WHERE id = ${id}::uuid FOR UPDATE`;
  if (rows.length === 0) throw captureNotFound();
}

/** Two accepts with one key run one after the other, so the second finds the first. */
export async function lockAcceptKey(tx: Prisma.TransactionClient, orgId: string, key: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`capture:${orgId}:${key}`}, 0))`;
}

/**
 * One command at a time per household puts things into a place from a capture,
 * so that the second sees what the first added and "already here" holds.
 */
export async function lockPlacing(tx: Prisma.TransactionClient, orgId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`capture-placing:${orgId}`}, 0))`;
}

/** What an items capture came to, and whether this change is what ended the looking. */
export interface Settled {
  status: CaptureStatus;
  ended: boolean;
  /** Proposals in all, and who it is looked at as. */
  found: number;
  userId: string | null;
}

/**
 * Works out the state of an items capture from its groups and proposals
 * (`group-state.ts`). A place capture is done when the place is saved: null.
 */
export async function settleSession(tx: Prisma.TransactionClient, sessionId: string): Promise<Settled | null> {
  const session = await tx.captureSession.findFirst({ where: { id: sessionId, purpose: { in: ['items', 'invoice'] } }, select: { status: true, userId: true } });
  if (!session) return null;
  const groups = await tx.captureGroup.findMany({ where: { sessionId }, orderBy: { position: 'asc' }, select: { status: true, failureCode: true } });
  const counts = await tx.proposal.groupBy({ by: ['status'], where: { sessionId }, _count: { _all: true } });
  const total = counts.reduce((sum, each) => sum + each._count._all, 0);
  const open = counts
    .filter((each) => (OPEN_STATUSES as readonly string[]).includes(each.status))
    .reduce((sum, each) => sum + each._count._all, 0);
  const status = captureStatusOf(groups.map((group) => group.status), { total, open });
  const ended = session.status === 'processing' && status !== 'processing';
  if (status !== session.status) {
    await tx.captureSession.update({
      where: { id: sessionId },
      data: {
        status,
        failureCode: status === 'failed' ? (groups[0]?.failureCode ?? null) : null,
        finishedAt: status === 'processing' ? null : ended ? new Date() : undefined,
      },
    });
  }
  return { status, ended, found: total, userId: session.userId };
}

/** Drops every group of a capture, so it can be read afresh. Its photos are let go first. */
export async function dropGroups(tx: Prisma.TransactionClient, sessionId: string): Promise<void> {
  await tx.capturePhoto.updateMany({ where: { sessionId }, data: { groupId: null } });
  await tx.proposal.updateMany({ where: { sessionId }, data: { groupId: null } });
  await tx.captureGroup.deleteMany({ where: { sessionId } });
}
