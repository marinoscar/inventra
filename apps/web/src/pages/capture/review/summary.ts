import type { ReviewState } from './useReview';

/** Where things will go, and the line under a review's title. */
export function placeSummary(r: ReviewState) {
  const { capture, place } = r;
  const here = r.places.options.find((option) => option.placeId === place.placeId);
  const path = here?.path ?? (place.placeId === capture.placeId ? capture.place?.path : undefined);
  const property = here?.propertyName ?? capture.place?.propertyName;
  const nothing = 'Nothing is saved until you add it.';
  return { path, subtitle: path ? `${path.join(', ')}, ${property}. ${nothing}` : nothing };
}
