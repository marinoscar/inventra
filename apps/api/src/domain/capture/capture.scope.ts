import type { Prisma } from '@prisma/client';

import { captureNotFound } from './capture.errors';

/** How long a command of this context may wait and run: an accept writes up to 40 items. */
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
 * `done` once nothing waits for a person; a capture that found nothing stays
 * `ready`. Only for items: a place capture is done when the place is saved.
 */
export async function settleSession(tx: Prisma.TransactionClient, sessionId: string): Promise<void> {
  const groups = await tx.proposal.groupBy({ by: ['status'], where: { sessionId }, _count: { _all: true } });
  const open = groups.some((group) => group.status === 'ready' || group.status === 'needs_answer');
  await tx.captureSession.updateMany({
    where: { id: sessionId, purpose: 'items', status: { in: ['ready', 'done'] } },
    data: { status: groups.length > 0 && !open ? 'done' : 'ready' },
  });
}
