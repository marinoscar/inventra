import { registerSystemSettingsNamespaces, type SystemSettingsNamespace } from '@marinoscar/platform-api/settings';
import { z } from 'zod';

const daysBefore = z.number().int().min(1).max(90);
const hour = z.number().int().min(0).max(23);
const schema = z.object({ daysBefore, hour });
const patch = z.object({ daysBefore: daysBefore.optional(), hour: hour.optional() });
export type InventoryAlertSettings = z.infer<typeof schema>;

/** The `inventoryAlerts` namespace of the system settings: when households are told. */
export const ALERTS_SYSTEM_SETTINGS = {
  key: 'inventoryAlerts',
  description: 'Inventory alerts: days before expiry, and the hour of the day they are sent.',
  storedSchema: schema,
  patchSchema: patch,
  putSchema: schema,
  wirePatchSchema: patch,
  responseSchema: schema,
  defaults: { daysBefore: 7, hour: 8 },
  requiredOnPut: false,
  merge: (current, changed) => ({ daysBefore: changed?.daysBefore ?? current.daysBefore, hour: changed?.hour ?? current.hour }),
} satisfies SystemSettingsNamespace<'inventoryAlerts', InventoryAlertSettings, Partial<InventoryAlertSettings>>;

registerSystemSettingsNamespaces([ALERTS_SYSTEM_SETTINGS as SystemSettingsNamespace]);

declare module '@marinoscar/platform-api/settings' {
  interface SystemSettingsNamespaces {
    inventoryAlerts: InventoryAlertSettings;
  }
}
