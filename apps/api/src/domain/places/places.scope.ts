import { BadRequestException } from '@nestjs/common';
import type { Principal } from '@marinoscar/platform-api/core';
import type { Prisma } from '@prisma/client';

import { propertyNotFound } from './places.errors';

/** The household is the signed-in person's active organization, never a request value. */
export function householdOf(principal: Principal): string {
  if (!principal.activeOrgId) throw new BadRequestException('Select an organization first');
  return principal.activeOrgId;
}

/**
 * Locks the properties' rows until the transaction ends. Every change to a tree
 * takes this lock first, so two changes to one property happen one after the
 * other and neither checks a tree that is about to change. Locks in id order.
 * Row-level security confines the rows to the household: 404 for any other id.
 */
export async function lockProperties(tx: Prisma.TransactionClient, ids: readonly string[]): Promise<void> {
  for (const id of [...new Set(ids)].sort()) {
    const rows = await tx.$queryRaw<unknown[]>`SELECT 1 FROM properties WHERE id = ${id}::uuid FOR UPDATE`;
    if (rows.length === 0) throw propertyNotFound();
  }
}
