/**
 * What a connected assistant may be given: two scopes, each a bundle of the
 * app's own permissions (a scope never grants more than the person holds), and
 * `/api/mcp` as the one protected resource an `oat_` token works on. Registered
 * at import time. The OAuth server is off until an administrator turns it on
 * (docs/runbooks/mcp.md).
 */
import { registerPlatformHostAppMetrics } from '@marinoscar/platform-api/host';
import { OAUTH_APP_METRICS, registerOAuthProtectedResource, registerOAuthScope } from '@marinoscar/platform-api/identity';

import { CAPTURE_PERMISSIONS } from '../../capture/capture.permissions';
import { CATALOG_PERMISSIONS } from '../../catalog/catalog.permissions';
import { PLACES_PERMISSIONS } from '../../places/places.permissions';

export const MCP_PATH = '/api/mcp';

const READ = [CATALOG_PERMISSIONS.INVENTORY_READ.id, PLACES_PERMISSIONS.PLACES_READ.id];

// The OAuth server's four counters (authorizations, tokens issued, refusals, registrations).
registerPlatformHostAppMetrics(OAUTH_APP_METRICS);

registerOAuthScope({
  id: 'inventory:read',
  title: 'Find things',
  description: 'See your household items, places and history.',
  permissions: READ,
  risk: 'low',
  default: true,
});

registerOAuthScope({
  id: 'inventory:write',
  title: 'Move things and suggest changes',
  description: 'Move a thing right away when only one fits. Everything else waits for you to confirm in Inventra.',
  permissions: [...READ, CATALOG_PERMISSIONS.INVENTORY_WRITE.id, PLACES_PERMISSIONS.PLACES_WRITE.id, CAPTURE_PERMISSIONS.CAPTURE_USE.id],
  risk: 'elevated',
});

registerOAuthProtectedResource({
  id: 'mcp',
  path: MCP_PATH,
  routePrefixes: [MCP_PATH],
  scopes: ['inventory:read', 'inventory:write'],
  name: 'Inventra',
});
