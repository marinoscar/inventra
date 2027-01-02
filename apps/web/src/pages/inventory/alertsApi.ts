import type { PlatformApiClient } from '@marinoscar/platform-web/core';

export interface Alert {
  id: string;
  kind: 'expiring' | 'expired' | 'low';
  productId: string;
  name: string;
  unit: string;
  quantity: number;
  keepAtLeast: number | null;
  expiresOn: string | null;
  place: string | null;
}

export const listAlerts = (api: PlatformApiClient) => api.get<{ items: Alert[]; daysBefore: number }>('/alerts');
