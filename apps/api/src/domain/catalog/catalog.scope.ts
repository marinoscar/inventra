import { BadRequestException } from '@nestjs/common';
import type { Principal } from '@marinoscar/platform-api/core';
import type { Prisma } from '@prisma/client';

import type { PrismaService } from '../../prisma/prisma.service';
import { catalogConflict, productNotFound } from './catalog.errors';

/**
 * One command in the signed-in person's household (their active organization,
 * never a request value). A caller that already holds such a transaction
 * passes it, and the command joins it.
 */
export function inHousehold<R>(
  prisma: PrismaService,
  principal: Principal,
  fn: (tx: Prisma.TransactionClient, orgId: string) => Promise<R>,
  tx?: Prisma.TransactionClient,
  /** How long a command of its own may wait and run, where the defaults (2 s, 5 s) are too short. */
  limits: { maxWait?: number; timeout?: number } = {},
): Promise<R> {
  const orgId = principal.activeOrgId;
  if (!orgId) throw new BadRequestException('Select an organization first');
  if (tx) return fn(tx, orgId);
  return prisma.runInOrg(orgId, (own) => fn(own, orgId), { userId: principal.userId, ...limits });
}

/**
 * Locks a product's row until the transaction ends. Archiving takes it for
 * update and adding a lot or an asset shares it, so a product is never archived
 * while something is being added to it. 404 for another household's id.
 */
export async function lockProduct(tx: Prisma.TransactionClient, id: string, mode: 'share' | 'update'): Promise<void> {
  const rows =
    mode === 'update'
      ? await tx.$queryRaw<unknown[]>`SELECT 1 FROM products WHERE id = ${id}::uuid FOR UPDATE`
      : await tx.$queryRaw<unknown[]>`SELECT 1 FROM products WHERE id = ${id}::uuid FOR SHARE`;
  if (rows.length === 0) throw productNotFound();
}

/**
 * For a command that adds a lot or an asset: the product exists, is not
 * archived, and stays so until the caller's transaction ends.
 */
export async function lockActiveProduct(tx: Prisma.TransactionClient, id: string): Promise<void> {
  await lockProduct(tx, id, 'share');
  const product = await tx.product.findUniqueOrThrow({ where: { id }, select: { archivedAt: true } });
  if (product.archivedAt) throw catalogConflict('PRODUCT_ARCHIVED');
}

/** The next `updatedAt`: always later than the last one, so a stale copy is always noticed. */
export const nextStamp = (previous: Date): Date => new Date(Math.max(Date.now(), previous.getTime() + 1));

/** `YYYY-MM-DD` to a `@db.Date` value and back. */
export const toDate = (value: string | null | undefined): Date | null | undefined =>
  value ? new Date(`${value}T00:00:00.000Z`) : (value as null | undefined);
export const fromDate = (value: Date | null): string | null => (value ? value.toISOString().slice(0, 10) : null);
