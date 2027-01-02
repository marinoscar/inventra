/**
 * The capture context's permission, as data (the app's part of
 * `src/platform/permissions.ts`). Viewers cannot capture. Accepting and undoing
 * also write inventory, so those routes ask for `inventory:write` too.
 */
export const CAPTURE_PERMISSIONS = {
  CAPTURE_USE: {
    id: 'capture:use',
    description: 'Photograph things and review what was found',
    scope: 'org',
    defaultGrants: ['contributor', 'org_admin'],
  },
} as const;
