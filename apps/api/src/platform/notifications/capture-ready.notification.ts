// `capture.ready`: the photos of a capture were looked at while the person was
// elsewhere. Registered by `./notification.manifest.ts`; raised by
// `domain/capture/identify.job.ts` after the proposals are saved. It carries a
// count and a link, never a name or anything read from the photo. In the browser
// (and the inbox) only: an email for every capture would be noise.
//
// An event key is persisted (preferences, delivery rows): never rename it.
import type { BrowserNotificationTemplate, NotificationRegistration } from '@marinoscar/platform-api/notifications';

/** The event key. Permanent. */
export const CAPTURE_READY_EVENT = 'capture.ready';

const browserTemplate: BrowserNotificationTemplate = (data) => {
  const { count, captureId, purpose } = data as { count?: unknown; captureId?: unknown; purpose?: unknown };
  const found = typeof count === 'number' ? count : 0;
  return {
    title: 'Your photos were looked at',
    body:
      found === 0
        ? 'Nothing was found in them.'
        : purpose === 'place'
          ? 'A place is ready to review.'
          : `${found} ${found === 1 ? 'thing is' : 'things are'} ready to review.`,
    link: typeof captureId === 'string' ? `/capture/${captureId}` : '/',
  };
};

export const CAPTURE_NOTIFICATIONS: readonly NotificationRegistration[] = [
  {
    event: {
      key: CAPTURE_READY_EVENT,
      label: 'Photos ready to review',
      description: 'Sent when photos you took have been looked at and you are no longer on that screen.',
      channels: ['browser'],
      defaultEnabled: true,
    },
    browserTemplate,
  },
];
