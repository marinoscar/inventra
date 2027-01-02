import type { Prisma } from '@prisma/client';

import type { LinkTargetKey } from './evidence.schemas';
import { isDrawable } from './evidence.pictures';

/**
 * The main picture of an item: `is_main` on one of its photo links, at most one
 * per item (partial unique indexes). The first photo takes it, a later one never
 * does, and when it goes the oldest remaining photo takes its place. Every
 * change to one item's links takes its lock first. A movement is not an item.
 */
export interface ItemTarget {
  key: Exclude<LinkTargetKey, 'movementId'>;
  id: string;
}

export const itemTarget = (target: { key: LinkTargetKey; id: string }): ItemTarget | null =>
  target.key === 'movementId' || target.key === 'purchaseId' ? null : { key: target.key, id: target.id.toLowerCase() };

/** Holds the items until the transaction ends. In a fixed order, so two commands cannot wait on each other. */
export async function lockItems(tx: Prisma.TransactionClient, orgId: string, items: readonly ItemTarget[]): Promise<void> {
  for (const name of [...new Set(items.map(({ key, id }) => `evidence:${orgId}:${key}:${id}`))].sort()) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${name}, 0))`;
  }
}

export async function hasMain(tx: Prisma.TransactionClient, { key, id }: ItemTarget): Promise<boolean> {
  return (await tx.evidenceLink.count({ where: { [key]: id, isMain: true } })) > 0;
}

/** An HEIC cannot be drawn itself: only its small versions can, so not once those are given up. */
export const canBeMain = (evidence: { kind: string; mimeType: string; previewState: string }) =>
  evidence.kind === 'photo' && (isDrawable(evidence.mimeType) || (evidence.mimeType === 'image/heic' && evidence.previewState !== 'failed'));

/** Gives an item that lost its main picture the oldest photo it still has, if any. */
export async function promoteMain(tx: Prisma.TransactionClient, item: ItemTarget): Promise<void> {
  if (await hasMain(tx, item)) return;
  const next = (
    await tx.evidenceLink.findMany({
      where: { [item.key]: item.id, evidence: { kind: 'photo' } },
      select: { id: true, evidence: { select: { kind: true, mimeType: true, previewState: true } } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    })
  ).find((link) => canBeMain(link.evidence));
  if (next) await tx.evidenceLink.update({ where: { id: next.id }, data: { isMain: true } });
}
