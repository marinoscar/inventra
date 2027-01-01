import type { Prisma } from '@prisma/client';

import type { Region } from '../picture-source';

/**
 * Who said where the thing is, best first: a person, then identification (#33),
 * then the automatic crop. A frame is only replaced by a source at least as
 * good, so nothing overwrites a person's.
 */
export const FOCUS_SOURCES = ['person', 'ai', 'auto'] as const;
export type FocusSource = (typeof FOCUS_SOURCES)[number];

/** The sources whose frame `source` may replace (besides having none). */
export const replaceableBy = (source: FocusSource): FocusSource[] => FOCUS_SOURCES.slice(FOCUS_SOURCES.indexOf(source));

export const mayReplaceFocus = (current: FocusSource | null, next: FocusSource) => current === null || replaceableBy(next).includes(current);

/** Saves a frame unless a better source already set one. One statement, so a race cannot undo a person. */
export async function applyFocus(
  tx: Prisma.TransactionClient,
  evidenceId: string,
  focus: Region,
  source: FocusSource,
): Promise<boolean> {
  const { count } = await tx.evidence.updateMany({
    where: { id: evidenceId, OR: [{ focusSource: null }, { focusSource: { in: replaceableBy(source) } }] },
    data: { focus: { ...focus }, focusSource: source },
  });
  return count > 0;
}
