/** Queueing the reading of a part, apart from the handler so that what queues it does not import it. */
import type { JobsService } from '@marinoscar/platform-api/jobs';
import type { Prisma } from '@prisma/client';

import { CAPTURE_INVOICE_JOB } from './capture.job-types';

/** Queued in the transaction that makes the part `waiting`. */
export function enqueueInvoice(jobs: JobsService, tx: Prisma.TransactionClient, orgId: string, sessionId: string, groupId: string) {
  return jobs.enqueueWithin(tx, {
    type: CAPTURE_INVOICE_JOB,
    reason: 'upload',
    subjectType: 'capture_group',
    subjectId: groupId,
    skipDedup: true,
    payload: { sessionId, orgId, groupId },
    orgId,
  });
}
