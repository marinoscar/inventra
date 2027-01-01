import { ConflictException, NotFoundException } from '@nestjs/common';
import { registerErrorCode } from '@marinoscar/platform-api/core';

const CONFLICTS = {
  RECORD_CHANGED: 'Someone changed this record since you opened it. Reload it and try again.',
  PRODUCT_HAS_STOCK: 'A product with stock left cannot be archived.',
  PRODUCT_ARCHIVED: 'This product is archived. Restore it first.',
  PRODUCT_CODE_TAKEN: 'Another product already has this code.',
  ASSET_ARCHIVED: 'This is archived. Restore it first.',
  ASSET_DISPOSED: 'This was got rid of. Use Undo in its history to bring it back.',
} as const;

export type CatalogConflictCode = keyof typeof CONFLICTS;

for (const [code, description] of Object.entries(CONFLICTS)) {
  registerErrorCode({ code, status: 409, description });
}

export function catalogConflict(code: CatalogConflictCode, details?: Record<string, unknown>): ConflictException {
  return new ConflictException({ code, message: CONFLICTS[code], ...(details ? { details } : {}) });
}

/** Another household's record answers the same as a missing one. */
export const productNotFound = () => new NotFoundException('Product not found');
export const assetNotFound = () => new NotFoundException('Asset not found');
