import type { UserConfig } from 'vite';

import config from '../../vite.config';

// Only the dev server breaks without this (a blank page: "does not provide an
// export named 'APP_SLUG'"), and no other test or build runs the dev server.
it('pre-bundles the CommonJS @app/shared package for the dev server', () => {
  expect((config as UserConfig).optimizeDeps?.include).toContain('@app/shared');
});
