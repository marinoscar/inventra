import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { nextSource, type FactSource } from './facts.rules';

export type FactSubject = { productId: string } | { assetId: string } | { lotId: string } | { purchaseId: string };

export interface FactWrite {
  field: string;
  /** Whether the stored value differs from what it was. */
  changed: boolean;
  /** The field has no value now: there is nothing left to know about it. */
  cleared?: boolean;
  /** Overrides the source of the whole call, for this field. */
  source?: FactSource;
}

/** The writes, with the fields named only a suggestion (`inferred`): nobody looked at them. */
export const suggesting = (writes: readonly FactWrite[], suggested?: ReadonlySet<string>): FactWrite[] =>
  writes.map((write) => (suggested?.has(write.field) ? { ...write, source: 'inferred' as const } : write));

const SELECT = {
  productId: true,
  assetId: true,
  lotId: true,
  field: true,
  source: true,
  sourceUrl: true,
  recordedByUserId: true,
  recordedAt: true,
  recordedBy: { select: { id: true, displayName: true, providerDisplayName: true } },
} satisfies Prisma.FactSelect;

type FactRow = Prisma.FactGetPayload<{ select: typeof SELECT }>;

/** A fact, with the name of the person who recorded it (null once they are gone). */
export type FactView = Omit<FactRow, 'recordedBy'> & { recordedBy: { id: string; name: string | null } | null };

/** How each field of a record is known. Always called in the transaction that writes the value. */
@Injectable()
export class FactsService {
  async record(
    tx: Prisma.TransactionClient,
    by: { orgId: string; userId: string },
    subject: FactSubject,
    writes: readonly FactWrite[],
    source: FactSource,
  ): Promise<void> {
    if (writes.length === 0) return;
    const fields = writes.map((write) => write.field);
    const known = await tx.fact.findMany({ where: { ...subject, field: { in: fields } }, select: { id: true, field: true, source: true } });
    const current = new Map(known.map((fact) => [fact.field, fact]));
    for (const write of writes) {
      const fact = current.get(write.field);
      if (write.cleared) {
        if (fact) await tx.fact.delete({ where: { id: fact.id } });
        continue;
      }
      const next = nextSource(fact?.source as FactSource | undefined, write.source ?? source, write.changed);
      if (!next) continue;
      // A changed value no longer comes from the page its old one did.
      const data = { source: next, recordedByUserId: by.userId, recordedAt: new Date(), ...(write.changed ? { sourceUrl: null } : {}) };
      if (fact) await tx.fact.update({ where: { id: fact.id }, data });
      else await tx.fact.create({ data: { ...subject, ...data, orgId: by.orgId, field: write.field } });
    }
  }

  /** The page each of these fields of a product came from, creating the (inferred) fact of one that has none. */
  async link(tx: Prisma.TransactionClient, by: { orgId: string; userId: string }, productId: string, urls: ReadonlyMap<string, string>): Promise<void> {
    for (const [field, sourceUrl] of urls) {
      await tx.fact.upsert({
        where: { orgId_productId_field: { orgId: by.orgId, productId, field } },
        create: { orgId: by.orgId, productId, field, source: 'inferred', sourceUrl, recordedByUserId: by.userId },
        update: { sourceUrl },
      });
    }
  }

  /** A lot split off another knows what that one knew, from the same sources. */
  async copyLot(tx: Prisma.TransactionClient, orgId: string, fromLotId: string, toLotId: string): Promise<void> {
    const facts = await tx.fact.findMany({
      where: { lotId: fromLotId },
      select: { field: true, source: true, sourceUrl: true, recordedByUserId: true, recordedAt: true },
    });
    if (facts.length) await tx.fact.createMany({ data: facts.map((fact) => ({ ...fact, orgId, lotId: toLotId })) });
  }

  /** The facts of a product and of the lots and assets named. */
  async list(tx: Prisma.TransactionClient, productId: string, assetIds: string[], lotIds: string[]): Promise<FactView[]> {
    const rows = await tx.fact.findMany({
      where: { OR: [{ productId }, { assetId: { in: assetIds } }, { lotId: { in: lotIds } }] },
      select: SELECT,
      orderBy: [{ field: 'asc' }, { id: 'asc' }],
    });
    return rows.map(({ recordedBy, ...fact }) => ({
      ...fact,
      recordedBy: recordedBy && { id: recordedBy.id, name: recordedBy.displayName ?? recordedBy.providerDisplayName },
    }));
  }
}
