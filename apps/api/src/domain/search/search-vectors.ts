/** The household's vectors in the database: what is waiting, what serves, what is read. */
import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import type { EntryField } from './search-index';
import { EMBEDDING, embeddingKey, hashText, nearest, partsOf, type Near } from './vectors';

/** At most this many entries are embedded in one call. */
export const EMBED_BATCH = 50;

export interface ServingModel {
  model: string;
  dimensions: number;
}

export interface Waiting {
  id: string;
  partsHash: string;
  parts: { part: string; text: string; hash: string }[];
}

@Injectable()
export class SearchVectors {
  /** Written entries whose texts the current model has not embedded. */
  async waiting(tx: Prisma.TransactionClient, orgId: string, limit = EMBED_BATCH): Promise<Waiting[]> {
    const key = embeddingKey();
    const ids = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM search_entries
      WHERE org_id = ${orgId}::uuid AND NOT stale AND parts_hash IS NOT NULL
        AND embedded_key IS DISTINCT FROM ${key}::text || '|' || parts_hash
      LIMIT ${limit}`;
    if (ids.length === 0) return [];
    const entries = await tx.searchEntry.findMany({ where: { id: { in: ids.map((row) => row.id) } }, select: { id: true, partsHash: true, fields: true } });
    return entries.map(({ id, partsHash, fields }) => ({
      id,
      partsHash: partsHash!,
      parts: partsOf(fields as unknown as EntryField[]).map((each) => ({ ...each, hash: hashText(each.text) })),
    }));
  }

  /** The vectors of the current model these entries have already, by content hash. */
  async known(tx: Prisma.TransactionClient, orgId: string, batch: readonly Waiting[]): Promise<Map<string, Uint8Array<ArrayBuffer>>> {
    const rows = await tx.searchVector.findMany({
      where: { orgId, entryId: { in: batch.map((entry) => entry.id) }, model: EMBEDDING.model, dimensions: EMBEDDING.dimensions },
      select: { contentHash: true, vector: true },
    });
    return new Map(rows.map((row) => [row.contentHash, row.vector]));
  }

  async store(tx: Prisma.TransactionClient, orgId: string, batch: readonly Waiting[], vectors: ReadonlyMap<string, Uint8Array<ArrayBuffer>>): Promise<void> {
    const { model, dimensions } = EMBEDDING;
    await tx.searchVector.deleteMany({ where: { orgId, model, entryId: { in: batch.map((entry) => entry.id) } } });
    await tx.searchVector.createMany({
      data: batch.flatMap((entry) =>
        entry.parts.map(({ part, hash }) => ({ orgId, entryId: entry.id, part, model, dimensions, contentHash: hash, vector: vectors.get(hash)! })),
      ),
    });
    for (const { id, partsHash } of batch) {
      // Changed since it was read: it stays waiting.
      await tx.searchEntry.updateMany({ where: { id, partsHash }, data: { embeddedKey: `${embeddingKey()}|${partsHash}` } });
    }
  }

  /** Once everything is embedded by the current model, the old models' vectors go. */
  async dropOld(tx: Prisma.TransactionClient, orgId: string): Promise<void> {
    await tx.searchVector.deleteMany({ where: { orgId, NOT: { model: EMBEDDING.model, dimensions: EMBEDDING.dimensions } } });
  }

  /**
   * Whose vectors answer. While a new model's are being made, the old ones
   * serve: vectors of two models are never compared.
   */
  async serving(tx: Prisma.TransactionClient, orgId: string): Promise<ServingModel> {
    const held = await tx.searchVector.groupBy({ by: ['model', 'dimensions'], where: { orgId }, _count: { _all: true } });
    const old = held
      .filter((group) => embeddingKey(group.model, group.dimensions) !== embeddingKey())
      .sort((a, b) => b._count._all - a._count._all)[0];
    if (!old || (await this.waiting(tx, orgId, 1)).length === 0) return EMBEDDING;
    return { model: old.model, dimensions: old.dimensions };
  }

  /** The entries nearest to any of the queries' vectors: one list per query. */
  async near(tx: Prisma.TransactionClient, orgId: string, model: ServingModel, queries: readonly Float32Array[], limit: number): Promise<Near[][]> {
    const rows = await tx.searchVector.findMany({
      where: { orgId, model: model.model, dimensions: model.dimensions },
      select: { entryId: true, part: true, vector: true },
    });
    return queries.map((query) => nearest(query, rows, limit));
  }
}
