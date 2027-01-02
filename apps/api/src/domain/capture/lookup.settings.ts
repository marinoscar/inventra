import { registerSystemSettingsNamespaces, type SystemSettingsNamespace } from '@marinoscar/platform-api/settings';
import { z } from 'zod';

const lookUpNewItems = z.boolean().describe('Look new items up on the web');
const schema = z.object({ lookUpNewItems });
const patch = z.object({ lookUpNewItems: lookUpNewItems.optional() });
export type LookupSettings = z.infer<typeof schema>;

/** The `itemLookup` namespace: whether new items are looked up without being asked. A household may set its own. */
export const ITEM_LOOKUP_SETTINGS = {
  key: 'itemLookup',
  description: 'Look new items up on the web.',
  storedSchema: schema,
  patchSchema: patch,
  putSchema: schema,
  wirePatchSchema: patch,
  responseSchema: schema,
  defaults: { lookUpNewItems: true },
  requiredOnPut: false,
  merge: (current, changed) => ({ lookUpNewItems: changed?.lookUpNewItems ?? current.lookUpNewItems }),
  org: { schema: patch, merge: 'override', readPermission: 'org_settings:read', writePermission: 'org_settings:write' },
} satisfies SystemSettingsNamespace<'itemLookup', LookupSettings, Partial<LookupSettings>>;

registerSystemSettingsNamespaces([ITEM_LOOKUP_SETTINGS as SystemSettingsNamespace]);

declare module '@marinoscar/platform-api/settings' {
  interface SystemSettingsNamespaces {
    itemLookup: LookupSettings;
  }
}
