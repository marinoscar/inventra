/**
 * The groups of an items capture: how photos are put into them, how their
 * proposals are numbered, and what they make of the capture. Pure.
 */
import { GROUP_SIZE, MAX_GROUP_PROPOSALS } from '@app/shared';

import type { CaptureStatus, CaptureSubject } from './capture.schemas';

export const GROUP_STATUSES = ['waiting', 'working', 'done', 'failed'] as const;
export type GroupStatus = (typeof GROUP_STATUSES)[number];

/** Statuses that still wait for a job. */
export const PENDING_GROUP_STATUSES: GroupStatus[] = ['waiting', 'working'];

/** What a person makes is listed after everything found in the photos. */
export const PERSON_POSITION = 10_000;

/** The photos of each group, in the order taken: fives, or all of one thing together. */
export function planGroups<T>(photos: readonly T[], subject: CaptureSubject): T[][] {
  const size = subject === 'one' ? Math.max(photos.length, 1) : GROUP_SIZE;
  return Array.from({ length: Math.ceil(photos.length / size) }, (_, index) => photos.slice(index * size, (index + 1) * size));
}

/** Each group numbers within its own band, so two finishing together never clash. */
export const positionOf = (groupPosition: number, index: number): number => (groupPosition - 1) * MAX_GROUP_PROPOSALS + index + 1;

/**
 * `processing` while a group waits for its job, then `failed` when every group
 * failed; `done` when nothing is left for a person, else `ready`. A capture that
 * found nothing stays `ready`; one whose failed groups were all dismissed is `done`.
 */
export function captureStatusOf(groups: readonly string[], proposals: { total: number; open: number }): CaptureStatus {
  if (groups.some((status) => (PENDING_GROUP_STATUSES as string[]).includes(status))) return 'processing';
  const failed = groups.filter((status) => status === 'failed').length;
  if (failed > 0 && failed === groups.length) return 'failed';
  return proposals.open === 0 && failed === 0 && (proposals.total > 0 || groups.length === 0) ? 'done' : 'ready';
}

/** How far the looking is, for the screens. */
export function progressOf(groups: ReadonlyArray<{ status: string; photos: number }>, found: number) {
  const count = (list: typeof groups) => list.reduce((sum, group) => sum + group.photos, 0);
  return { donePhotos: count(groups.filter((group) => group.status === 'done')), totalPhotos: count(groups), found };
}
