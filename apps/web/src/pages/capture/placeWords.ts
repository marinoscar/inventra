// "Where it goes" takes words. This only looks a name up in the places the
// browser already lists; the API still decides whether the place may be used.
import type { Place, Property } from '../properties/api';

export interface PlaceOption {
  placeId: string;
  propertyId: string;
  propertyName: string;
  name: string;
  /** Names from the top place down to this one. */
  path: string[];
  /** "Hillside house, Pantry, Shelf 1". */
  label: string;
}

export const placeLabel = (propertyName: string, path: readonly string[]) => [propertyName, ...path].join(', ');

export function placeOptions(data: ReadonlyArray<{ property: Property; places: Place[] }>): PlaceOption[] {
  return data.flatMap(({ property, places }) =>
    places.map((place) => ({
      placeId: place.id,
      propertyId: property.id,
      propertyName: property.name,
      name: place.name,
      path: place.path,
      label: placeLabel(property.name, place.path),
    })),
  );
}

const SMALL_WORDS = new Set(['the', 'a', 'an', 'in', 'on', 'at', 'of', 'my', 'our', 'inside', 'to']);

export const words = (text: string) =>
  text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word && !SMALL_WORDS.has(word));

// A number must be the whole word: "shelf 1" is not "shelf 10".
const fits = (word: string, among: readonly string[]) => among.some((each) => (/^\d+$/.test(word) ? each === word : each.startsWith(word)));

/**
 * The places the words name: every word is somewhere in the full path and at
 * least one is in the place's own name, so "garage" is the garage and not every
 * shelf in it. A name said in full wins over one that only starts like it.
 */
export function matchPlaces(options: readonly PlaceOption[], text: string): PlaceOption[] {
  const typed = text.trim().toLowerCase();
  const asked = words(text);
  if (asked.length === 0) return [];
  const whole = options.filter((option) => option.label.toLowerCase() === typed);
  if (whole.length) return whole;
  const found = options.filter((option) => {
    const all = words(option.label);
    const own = words(option.name);
    return asked.every((word) => fits(word, all)) && asked.some((word) => fits(word, own));
  });
  const named = found.filter((option) => words(option.name).join(' ') === asked.join(' '));
  return named.length ? named : found;
}

export interface NewPlaceOffer {
  name: string;
  propertyId: string;
  parentId: string | null;
  /** Where it would be, as a person reads it. */
  inside: string;
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const plain = (text: string) => capital(text.trim().replace(/^(the|a|an|my|our)\s+/i, ''));

/**
 * What to offer when no place has the name. "top shelf in the pantry" with a
 * pantry that exists offers "Top shelf" inside it; otherwise the top level of the
 * property last used, or of each property.
 */
export function offerNewPlaces(
  options: readonly PlaceOption[],
  properties: readonly Property[],
  text: string,
  preferredPropertyId?: string | null,
): NewPlaceOffer[] {
  if (words(text).length === 0) return [];
  const split = /^(.+?)\s+(?:in|on|at|inside)\s+(.+)$/i.exec(text.trim());
  if (split) {
    const name = plain(split[1]!);
    const parents = matchPlaces(options, split[2]!).slice(0, 3);
    if (parents.length) {
      return parents.map((parent) => ({ name, propertyId: parent.propertyId, parentId: parent.placeId, inside: parent.label }));
    }
  }
  const tail = split ? words(split[2]!).join(' ') : null;
  const namedProperty = properties.find((property) => words(property.name).join(' ') === tail);
  const name = plain(namedProperty ? split![1]! : text);
  const preferred = properties.find((property) => property.id === preferredPropertyId);
  const where = namedProperty ? [namedProperty] : preferred ? [preferred] : properties.slice(0, 3);
  return where.map((property) => ({ name, propertyId: property.id, parentId: null, inside: property.name }));
}
