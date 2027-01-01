import { ConflictException, NotFoundException } from '@nestjs/common';
import { registerErrorCode } from '@marinoscar/platform-api/core';

const CONFLICTS = {
  PLACE_CYCLE: 'A place cannot be moved inside itself.',
  PLACE_TOO_DEEP: 'Places can be at most 8 levels deep.',
  PLACE_NAME_TAKEN: 'A place with this name already exists here (archived places count).',
  PLACE_NOT_EMPTY: 'Only an empty place can be deleted.',
  PLACE_ARCHIVED: 'This place is archived. Restore it first.',
  PROPERTY_ARCHIVED: 'This property is archived. Restore it first.',
} as const;

export type PlaceConflictCode = keyof typeof CONFLICTS;

for (const [code, description] of Object.entries(CONFLICTS)) {
  registerErrorCode({ code, status: 409, description });
}

export function placeConflict(code: PlaceConflictCode, details?: Record<string, unknown>): ConflictException {
  return new ConflictException({ code, message: CONFLICTS[code], ...(details ? { details } : {}) });
}

/** Another household's record answers the same as a missing one. */
export const placeNotFound = () => new NotFoundException('Place not found');
export const propertyNotFound = () => new NotFoundException('Property not found');
