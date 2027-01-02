// The app's shareable resource types. Making a table shareable is one
// `registerResourceType` call (roles, the minimum role per action, ownership,
// `loadOwners`), made at import time before bootstrap; sharing itself then
// needs no further code (`POST /api/grants`, the web `ShareDialog`).
//
// None ships: every member of a household sees its records, so nothing is shared
// record by record.
//
// Add yours to this array; `sharing.slice.ts` registers each when the slice is on.
// A type id is permanent once grants of it exist: list it in `resourceTypeIds` of
// `test/conformance.spec.ts`.
import type { ResourceTypeDef } from '@marinoscar/platform-api/sharing';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- a type's role union is its own
export const APP_RESOURCE_TYPES: readonly ResourceTypeDef<any>[] = [];
