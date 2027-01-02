// Fills the platform's static registries once, at import time, before
// bootstrap: roles and permissions (the mounted slices' and the app's), every
// platform model with a foreign key to `User` plus the app's, and every
// platform model's ownership kind plus the app's. Platform entries register
// first, so a collision names the app. Imported for its side effect by
// `src/prisma/prisma.service.ts` (before the first scoped client) and by the
// conformance spec.
import {
  registerPlatformModelOwnership,
  registerPlatformPermissions,
  registerPlatformUserOwnedModels,
} from '@marinoscar/platform-api/manifest';

import { DOCUMENT_MODEL_OWNERSHIP, DOCUMENT_USER_OWNED_MODELS } from '../documents/documents.ownership';
import { ASK_MODEL_OWNERSHIP, ASK_USER_OWNED_MODELS } from '../domain/ask/ask.ownership';
import { CAPTURE_MODEL_OWNERSHIP, CAPTURE_USER_OWNED_MODELS } from '../domain/capture/capture.ownership';
import { CATALOG_MODEL_OWNERSHIP, CATALOG_USER_OWNED_MODELS } from '../domain/catalog/catalog.ownership';
import { EVIDENCE_MODEL_OWNERSHIP, EVIDENCE_USER_OWNED_MODELS } from '../domain/evidence/evidence.ownership';
import { PLACES_MODEL_OWNERSHIP, PLACES_USER_OWNED_MODELS } from '../domain/places/places.ownership';
import { SEARCH_MODEL_OWNERSHIP } from '../domain/search/search.ownership';
import { STOCK_MODEL_OWNERSHIP, STOCK_USER_OWNED_MODELS } from '../domain/stock/stock.ownership';
import { APP_MODEL_OWNERSHIP, APP_USER_OWNED_MODELS } from '../notes/notes.ownership';
import { PERMISSION_OPTIONS } from './permissions';

registerPlatformPermissions(PERMISSION_OPTIONS);
registerPlatformUserOwnedModels([
  ...APP_USER_OWNED_MODELS,
  ...DOCUMENT_USER_OWNED_MODELS,
  ...PLACES_USER_OWNED_MODELS,
  ...CATALOG_USER_OWNED_MODELS,
  ...STOCK_USER_OWNED_MODELS,
  ...EVIDENCE_USER_OWNED_MODELS,
  ...CAPTURE_USER_OWNED_MODELS,
  ...ASK_USER_OWNED_MODELS,
]);
registerPlatformModelOwnership([
  ...APP_MODEL_OWNERSHIP,
  ...DOCUMENT_MODEL_OWNERSHIP,
  ...PLACES_MODEL_OWNERSHIP,
  ...CATALOG_MODEL_OWNERSHIP,
  ...STOCK_MODEL_OWNERSHIP,
  ...EVIDENCE_MODEL_OWNERSHIP,
  ...CAPTURE_MODEL_OWNERSHIP,
  ...SEARCH_MODEL_OWNERSHIP,
  ...ASK_MODEL_OWNERSHIP,
]);
