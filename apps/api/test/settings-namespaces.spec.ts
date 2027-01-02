// The app's composition registers every system settings namespace it reads,
// including `jobs`, which `JobsModule.forRoot()` registers itself. Without `jobs` the nightly
// job-history purge would find no policy, and a PATCH of `jobs` would be
// dropped by the validation pipe.
import { DEFAULT_JOBS_POLICY } from '@marinoscar/platform-api/jobs';
import {
  composeDefaultSystemSettings,
  composePatchSystemSettingsSchema,
  systemSettingsNamespaceRegistry,
} from '@marinoscar/platform-api/settings';

import '../src/platform/platform';

describe('system settings namespaces', () => {
  it('registers jobs (from JobsModule.forRoot())', () => {
    expect(systemSettingsNamespaceRegistry.ids()).toContain('jobs');
  });

  it('defaults jobs to the shipped policy, so the job-history purge has one', () => {
    expect(composeDefaultSystemSettings()).toMatchObject({ jobs: DEFAULT_JOBS_POLICY });
  });

  it('accepts the namespace in a PATCH /api/system-settings body', () => {
    const body = { jobs: { history: { purgeEnabled: false } } };
    expect(composePatchSystemSettingsSchema().parse(body)).toEqual(body);
  });
});
