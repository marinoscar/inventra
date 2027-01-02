/**
 * Which captures still wait, for the system or a person, and in which section
 * of "To review". A `ready` capture where nothing was found (no open proposal,
 * no place seen, no failed group) has nothing to come back to, and neither has
 * one whose photos were all deleted.
 */
import { Prisma } from '@prisma/client';

import type { ReviewSection } from './capture.schemas';
import { OPEN_STATUSES } from './proposal-state';

const GROUPED = { in: ['items', 'invoice'] } satisfies Prisma.StringFilter;
const HAS_FAILED_GROUP = { purpose: GROUPED, groups: { some: { status: 'failed' } } } satisfies Prisma.CaptureSessionWhereInput;

const section = (where: Prisma.CaptureSessionWhereInput): Prisma.CaptureSessionWhereInput => ({ photos: { some: {} }, ...where });

/** Apart from one another: a capture is in one at most. */
export const SECTIONS: Record<ReviewSection, Prisma.CaptureSessionWhereInput> = {
  ready: section({
    status: 'ready',
    NOT: HAS_FAILED_GROUP,
    OR: [
      { purpose: GROUPED, proposals: { some: { status: { in: [...OPEN_STATUSES] } } } },
      { purpose: 'place', placeResult: { not: Prisma.DbNull } },
    ],
  }),
  working: section({ status: 'processing', NOT: HAS_FAILED_GROUP }),
  needs_hand: section({ OR: [{ status: 'failed' }, { ...HAS_FAILED_GROUP, status: { in: ['processing', 'ready'] } }] }),
};

export const OPEN: Prisma.CaptureSessionWhereInput = { OR: Object.values(SECTIONS) };
