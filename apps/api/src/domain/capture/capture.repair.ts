import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { CaptureMatching } from './capture.matching';
import { CaptureRecovery } from './capture.recovery';
import { lockSession } from './capture.scope';
import { OPEN_STATUSES } from './proposal-state';

export interface Repairable {
  id: string;
  purpose: string;
  status: string;
  placeId: string | null;
  proposals: Array<Prisma.ProposalGetPayload<object>>;
}

/**
 * What is put right before captures are shown, on their own screen or in "To
 * review": one whose job is gone is `failed`, and a proposal pointing at an
 * archived product, or in a capture of a place and matching something added
 * since, is matched again. What needs it is found without a lock; each such
 * capture is then locked once, all in one order, so two readers never wait on
 * each other.
 */
@Injectable()
export class CaptureRepair {
  constructor(
    private readonly matching: CaptureMatching,
    private readonly recovery: CaptureRecovery,
  ) {}

  /** True when something changed, so it is to be read again. */
  async repair(tx: Prisma.TransactionClient, rows: readonly Repairable[]): Promise<boolean> {
    const isOpen = (proposal: Repairable['proposals'][number]) => (OPEN_STATUSES as readonly string[]).includes(proposal.status);
    const archived = await this.matching.staleSessions(tx, rows.flatMap((row) => row.proposals.filter(isOpen)));
    const placed = rows.filter((row) => row.purpose === 'items' && row.placeId).map((row) => row.id);
    const behind = placed.length ? await this.matching.behind(tx, { sessionId: { in: placed } }) : [];
    const abandoned = await this.recovery.abandoned(tx, rows.filter((row) => row.status === 'processing').map((row) => row.id));
    let changed = false;
    for (const row of [...rows].sort((a, b) => (a.id < b.id ? -1 : 1))) {
      const reading = row.proposals.filter((proposal) => isOpen(proposal) && proposal.labelReading === 'reading');
      const rereading = row.proposals.filter((proposal) => isOpen(proposal) && proposal.photoReading === 'reading');
      const lost = abandoned.has(row.id);
      const late = behind.filter((proposal) => proposal.sessionId === row.id).map((proposal) => proposal.id);
      if (!lost && !reading.length && !rereading.length && !archived.has(row.id) && !late.length) continue;
      await lockSession(tx, row.id);
      if (lost) changed = Boolean(await this.recovery.failAbandonedCapture(tx, row.id)) || changed;
      for (const proposal of reading) changed = (await this.recovery.failAbandonedLabel(tx, proposal.id)) || changed;
      for (const proposal of rereading) changed = (await this.recovery.failAbandonedPhotoReading(tx, proposal.id)) || changed;
      if (late.length) {
        await this.matching.run(tx, { id: { in: late } });
        changed = true;
      }
      if (archived.has(row.id)) changed = (await this.matching.rematchArchived(tx, { sessionId: row.id })) || changed;
    }
    return changed;
  }
}
