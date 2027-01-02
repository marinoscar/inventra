export const ASK_PERMISSIONS = {
  ASK_USE: {
    id: 'ask:use',
    description: "Ask the assistant about the household's records",
    scope: 'org',
    defaultGrants: ['contributor', 'viewer', 'org_admin'],
  },
} as const;
