/**
 * The places context's permissions, as data (the app's part of
 * `src/platform/permissions.ts`). The exact strings the controllers enforce and
 * the web app checks. They cover properties too.
 */
export const PLACES_PERMISSIONS = {
  PLACES_READ: {
    id: 'places:read',
    description: "See the household's properties and places",
    scope: 'org',
    defaultGrants: ['contributor', 'viewer', 'org_admin'],
  },
  PLACES_WRITE: {
    id: 'places:write',
    description: "Add, change, move and archive the household's properties and places",
    scope: 'org',
    defaultGrants: ['contributor', 'org_admin'],
  },
} as const;
