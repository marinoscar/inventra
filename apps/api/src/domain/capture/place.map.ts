/**
 * The model's answer about a place, checked and cut to size, and where it would
 * go among the household's places. Pure. Everything here is data from a photo:
 * nothing in it is obeyed.
 */
import { PLACE_KINDS } from '../places/places.schemas';
import { MAX_SPOTS } from './capture.schemas';
import { cut, extraDetails, insideBox } from './identify.map';
import type { PlaceAnswer } from './place.schema';

type PlaceKind = (typeof PLACE_KINDS)[number];
type Box = { x: number; y: number; w: number; h: number };

const NAMES = 3;

/** What is stored on the capture. */
export interface PlaceResult {
  names: string[];
  kind: PlaceKind;
  description: string | null;
  extraDetails: Array<{ label: string; value: string }>;
  insideOf: string | null;
  storageSpots: Array<{ name: string; kind: PlaceKind; box: Box | null }>;
}

/** The places context's `directory`: what new things can go into. */
export type Directory = Array<{
  id: string;
  name: string;
  places: Array<{ id: string; parentId: string | null; name: string; path: string[] }>;
}>;

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const kindOf = (value: string, fallback: PlaceKind): PlaceKind =>
  PLACE_KINDS.find((kind) => kind === value.trim().toLowerCase()) ?? fallback;

/** The first of each name, ignoring case. */
const unique = <T>(list: T[], name: (item: T) => string) =>
  list.filter((item, index) => list.findIndex((other) => same(name(other), name(item))) === index);

/** Null: the photos do not show a place. */
export function toPlaceResult(answer: PlaceAnswer): PlaceResult | null {
  const names = unique(
    answer.names.flatMap((name) => cut(name, 120) ?? []),
    (name) => name,
  ).slice(0, NAMES);
  if (names.length === 0) return null;
  const spots = answer.storageSpots.flatMap((spot) => {
    const name = cut(spot.name, 120);
    return name ? [{ name, kind: kindOf(spot.kind, 'other'), box: insideBox(spot.box) }] : [];
  });
  return {
    names,
    kind: kindOf(answer.kind, 'other'),
    description: cut(answer.description, 500),
    extraDetails: extraDetails(answer.extraDetails),
    insideOf: cut(answer.insideOf, 120),
    storageSpots: unique(spots, (spot) => spot.name).slice(0, MAX_SPOTS),
  };
}

/**
 * Where to preselect: the place the capture was started in; else the one place or
 * property the model's `insideOf` names; else the only property.
 */
function inside(insideOf: string | null, startedIn: string | null, directory: Directory) {
  const at = (property: Directory[number], place?: Directory[number]['places'][number]) => ({
    propertyId: property.id,
    propertyName: property.name,
    parentId: place?.id ?? null,
    path: place?.path ?? [],
  });
  const places = directory.flatMap((property) => property.places.map((place) => ({ property, place })));
  const started = places.find(({ place }) => place.id === startedIn);
  if (started) return at(started.property, started.place);
  if (insideOf) {
    const property = directory.find((candidate) => same(candidate.name, insideOf));
    if (property) return at(property);
    const named = places.filter(({ place }) => same(place.name, insideOf));
    if (named.length === 1) return at(named[0]!.property, named[0]!.place);
  }
  return directory.length === 1 ? at(directory[0]!) : null;
}

/** The place of that name in the property, the one directly under `parentId` first. */
export function namesake(directory: Directory, propertyId: string, parentId: string | null, name: string) {
  const property = directory.find((candidate) => candidate.id === propertyId);
  const named = property?.places.filter((place) => same(place.name, name)) ?? [];
  const place = named.find((candidate) => candidate.parentId === parentId) ?? named[0];
  return property && place ? { id: place.id, propertyId, propertyName: property.name, path: place.path } : null;
}

export function placeSuggestion(result: PlaceResult, startedIn: string | null, directory: Directory) {
  const where = inside(result.insideOf, startedIn, directory);
  return {
    ...result,
    names: result.names.map((name) => ({
      name,
      existing: where ? namesake(directory, where.propertyId, where.parentId, name) : null,
    })),
    inside: where,
  };
}
