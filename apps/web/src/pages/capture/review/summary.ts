import type { ReviewState } from './useReview';

/** Where things will go, and the line under a review's title. */
export function placeSummary(r: ReviewState) {
  const { capture, place } = r;
  const here = r.places.options.find((option) => option.placeId === place.placeId);
  // Before the places have loaded, the capture's own names it.
  const own = place.placeId === capture.placeId ? capture.place : null;
  const path = here?.path ?? own?.path;
  const property = here?.propertyName ?? capture.place?.propertyName;
  const nothing = 'Nothing is saved until you add it.';
  return { path, property, name: path?.at(-1), subtitle: path ? `${path.join(', ')}, ${property}. ${nothing}` : nothing };
}
