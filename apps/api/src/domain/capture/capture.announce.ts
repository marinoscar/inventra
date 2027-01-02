/** "Your photos are ready": said by whatever ends the looking at a capture. */
import type { Logger } from '@nestjs/common';
import type { NotificationsService } from '@marinoscar/platform-api/notifications';

import { CAPTURE_READY_EVENT } from '../../platform/notifications/capture-ready.notification';
import type { Settled } from './capture.scope';

/** A screen that asked for the capture this recently is still open: nobody is notified. */
export const STILL_WATCHING_MS = 15_000;

export const stillWatching = (watchedAt: Date | null): boolean => Boolean(watchedAt && Date.now() - watchedAt.getTime() < STILL_WATCHING_MS);

/**
 * Called after the commit, and only where the looking ended: one notification
 * for a whole capture that has something to review, when the screen that showed
 * it was left. It never fails the caller.
 */
export async function announceReady({
  notifications,
  watchedAt,
  sessionId,
  settled,
  jobId,
  logger,
}: {
  /** Absent when the notifications slice is not mounted. */
  notifications: NotificationsService | undefined;
  watchedAt: () => Promise<Date | null>;
  sessionId: string;
  settled: Settled | null;
  jobId: string;
  logger: Logger;
}): Promise<void> {
  if (!settled?.ended || settled.status !== 'ready' || !settled.userId || !notifications) return;
  try {
    if (stillWatching(await watchedAt())) return;
    await notifications.notifyNow(CAPTURE_READY_EVENT, settled.userId, { count: settled.found, captureId: sessionId });
  } catch (error) {
    logger.warn(`job ${jobId}: notifying failed (${error instanceof Error ? error.name : 'unknown'})`);
  }
}
