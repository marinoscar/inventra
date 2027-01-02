// `inventory.expiring` and `inventory.low`: one per person per run, raised by
// `domain/alerts/alerts.job.ts` after the alerts are saved. In the bell and by
// email; no push, which the platform cannot declare as off by default.
//
// An event key is persisted (preferences, delivery rows): never rename it.
import type { BrowserNotificationTemplate, NotificationRegistration } from '@marinoscar/platform-api/notifications';

import { expiringLink, listNames, LOW_LINK, type InventoryAlertData } from './inventory-alerts.words';

/** The event keys. Permanent. */
export const INVENTORY_EXPIRING_EVENT = 'inventory.expiring';
export const INVENTORY_LOW_EVENT = 'inventory.low';

const template =
  (title: string, link: (data: InventoryAlertData) => string): BrowserNotificationTemplate =>
  (data) => ({ title, body: listNames(data as InventoryAlertData), link: link(data as InventoryAlertData) });

export const INVENTORY_ALERT_NOTIFICATIONS: readonly NotificationRegistration[] = [
  {
    event: {
      key: INVENTORY_EXPIRING_EVENT,
      label: 'Things that expire',
      description: 'Sent when something you keep is about to expire or has expired.',
      channels: ['email', 'browser'],
      defaultEnabled: true,
    },
    emailTemplate: 'inventory-expiring',
    browserTemplate: template('Expiring soon or expired', expiringLink),
  },
  {
    event: {
      key: INVENTORY_LOW_EVENT,
      label: 'Running low',
      description: 'Sent when there is less of something than you said to keep.',
      channels: ['email', 'browser'],
      defaultEnabled: true,
    },
    emailTemplate: 'inventory-low',
    browserTemplate: template('Running low', () => LOW_LINK),
  },
];
