/**
 * Making, queueing and dropping the groups of a capture. Every function runs in
 * the caller's transaction, with the capture locked.
 */
import type { JobsService } from '@marinoscar/platform-api/jobs';
import type { Prisma } from '@prisma/client';

import type { CapturePurpose, CaptureSubject } from './capture.schemas';
import { planGroups } from './group-state';
import { enqueueIdentify } from './identify.job';
import { enqueueInvoice } from './invoice.queue';
import type { PartPlan } from './invoice.map';
import { enqueuePlace } from './place.job';

type Tx = Prisma.TransactionClient;

async function createGroups(tx: Tx, orgId: string, sessionId: string, subject: CaptureSubject): Promise<void> {
  const photos = await tx.capturePhoto.findMany({ where: { sessionId, isLabel: false }, orderBy: { position: 'asc' }, select: { id: true } });
  for (const [index, members] of planGroups(photos, subject).entries()) {
    const { id } = await tx.captureGroup.create({ data: { orgId, sessionId, position: index + 1 }, select: { id: true } });
    await tx.capturePhoto.updateMany({ where: { id: { in: members.map((photo) => photo.id) } }, data: { groupId: id } });
  }
}

/** Puts these groups back to `waiting`, each with its job. The number queued. */
export async function queueGroups(
  jobs: JobsService,
  tx: Tx,
  orgId: string,
  sessionId: string,
  where: Prisma.CaptureGroupWhereInput = {},
): Promise<number> {
  const groups = await tx.captureGroup.findMany({ where: { ...where, sessionId }, orderBy: { position: 'asc' }, select: { id: true } });
  const { purpose } = await tx.captureSession.findUniqueOrThrow({ where: { id: sessionId }, select: { purpose: true } });
  const enqueue = purpose === 'invoice' ? enqueueInvoice : enqueueIdentify;
  await tx.captureGroup.updateMany({
    where: { id: { in: groups.map((group) => group.id) } },
    data: { status: 'waiting', failureCode: null },
  });
  for (const { id } of groups) await enqueue(jobs, tx, orgId, sessionId, id);
  return groups.length;
}

/** Has the photos looked at for what they are for: the place, or every group of items. */
export async function startLooking(
  jobs: JobsService,
  tx: Tx,
  orgId: string,
  sessionId: string,
  purpose: CapturePurpose,
  subject: CaptureSubject,
  /** Of a document: its pages in parts (`invoice.pages.ts`), worked out before the transaction. */
  parts: readonly PartPlan[] = [],
): Promise<void> {
  if (purpose === 'place') {
    await enqueuePlace(jobs, tx, orgId, sessionId);
    return;
  }
  if (!(await tx.captureGroup.count({ where: { sessionId } }))) {
    if (purpose === 'invoice') {
      await tx.captureGroup.createMany({ data: parts.map((part, index) => ({ orgId, sessionId, position: index + 1, part: part as object })) });
    } else await createGroups(tx, orgId, sessionId, subject);
  }
  await queueGroups(jobs, tx, orgId, sessionId);
}

/** Takes the failed groups out of the open work; their photos stay. The number dropped. */
export async function dropFailedGroups(tx: Tx, sessionId: string): Promise<number> {
  const groups = await tx.captureGroup.findMany({ where: { sessionId, status: 'failed' }, select: { id: true } });
  const ids = groups.map((group) => group.id);
  await tx.capturePhoto.updateMany({ where: { groupId: { in: ids } }, data: { groupId: null } });
  await tx.proposal.updateMany({ where: { groupId: { in: ids } }, data: { groupId: null } });
  await tx.captureGroup.deleteMany({ where: { id: { in: ids } } });
  return ids.length;
}
