import { isPlatformApiError } from '@marinoscar/platform-web/core';

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** What `PLACE_NOT_EMPTY` says is still inside, from its details. */
function stillInside(details: unknown): string {
  const { places = 0, lots = 0, assets = 0 } = (details ?? {}) as { places?: number; lots?: number; assets?: number };
  const parts = [
    places > 0 ? count(places, 'place', 'places') : null,
    lots > 0 ? count(lots, 'stock lot', 'stock lots') : null,
    assets > 0 ? count(assets, 'asset', 'assets') : null,
  ].filter((part): part is string => part !== null);
  return parts.length === 0 ? '' : ` Still inside: ${parts.join(', ')}.`;
}

const MESSAGES: Record<string, string> = {
  PLACE_CYCLE: 'A place cannot go inside itself or inside something it holds.',
  PLACE_TOO_DEEP: 'That is too deep. Places go 8 levels at most.',
  PLACE_NAME_TAKEN: 'A place with that name is already here. Archived places count too.',
  PLACE_ARCHIVED: 'That place is archived. Restore it first.',
  PROPERTY_ARCHIVED: 'That property is archived. Restore it first.',
};

/** A failed call, in words a person can act on. */
export function errorMessage(error: unknown): string {
  if (!isPlatformApiError(error)) return 'Could not reach the server. Try again.';
  if (error.code === 'PLACE_NOT_EMPTY') return `This place is not empty, so it was not deleted.${stillInside(error.details)}`;
  return (error.code && MESSAGES[error.code]) || error.message;
}
