/**
 * The inventory permissions, as data (the app's part of
 * `src/platform/permissions.ts`). The exact strings the catalog and stock
 * controllers enforce and the web app checks.
 */
export const CATALOG_PERMISSIONS = {
  INVENTORY_READ: {
    id: 'inventory:read',
    description: "See the household's items and where they are",
    scope: 'org',
    defaultGrants: ['contributor', 'viewer', 'org_admin'],
  },
  INVENTORY_WRITE: {
    id: 'inventory:write',
    description: "Add, change and archive the household's items",
    scope: 'org',
    defaultGrants: ['contributor', 'org_admin'],
  },
} as const;
