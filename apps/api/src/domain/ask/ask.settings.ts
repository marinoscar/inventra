import { registerSystemSettingsNamespaces, type SystemSettingsNamespace } from '@marinoscar/platform-api/settings';
import { z } from 'zod';

const costLimitUsd = z.number().positive().max(10);
const schema = z.object({ costLimitUsd });
const patch = z.object({ costLimitUsd: costLimitUsd.optional() });
export type AskSettings = z.infer<typeof schema>;

/** The `ask` namespace of the system settings: what one answer may cost. */
export const ASK_SYSTEM_SETTINGS = {
  key: 'ask',
  description: 'Ask: the most one answer may cost, in US dollars.',
  storedSchema: schema,
  patchSchema: patch,
  putSchema: schema,
  wirePatchSchema: patch,
  responseSchema: schema,
  defaults: { costLimitUsd: 0.1 },
  requiredOnPut: false,
  merge: (current, changed) => ({ costLimitUsd: changed?.costLimitUsd ?? current.costLimitUsd }),
} satisfies SystemSettingsNamespace<'ask', AskSettings, Partial<AskSettings>>;

registerSystemSettingsNamespaces([ASK_SYSTEM_SETTINGS as SystemSettingsNamespace]);

declare module '@marinoscar/platform-api/settings' {
  interface SystemSettingsNamespaces {
    ask: AskSettings;
  }
}
