import type { Place, Property } from './api';
import { lineage, placeIndex } from './tree';

// Label sizes and what goes on a label. Dimensions are millimetres on paper.

export type LabelSizeId = '62x29' | '50x25' | 'a4' | 'letter';

export interface LabelSize {
  name: string;
  /** One label. */
  width: number;
  height: number;
  /** The QR code with its quiet zone. */
  code: number;
  page: { width: number; height: number };
  /** Absent: one label fills the page. Present: a sheet of 24, three across. */
  sheet?: { top: number; left: number; columnGap: number };
}

export const LABEL_SIZES: Record<LabelSizeId, LabelSize> = {
  '62x29': { name: '62 × 29 mm', width: 62, height: 29, code: 29, page: { width: 62, height: 29 } },
  '50x25': { name: '50 × 25 mm', width: 50, height: 25, code: 25, page: { width: 50, height: 25 } },
  a4: { name: 'A4 sheet of 24', width: 63.5, height: 33.9, code: 30, page: { width: 210, height: 297 }, sheet: { top: 12.9, left: 7.25, columnGap: 2.5 } },
  letter: { name: 'Letter sheet of 24', width: 66.7, height: 31.75, code: 29, page: { width: 215.9, height: 279.4 }, sheet: { top: 12.7, left: 4.75, columnGap: 3.1 } },
};

export const PER_SHEET = 24;

/** What a label's code holds: the app's address and the random code, nothing else. */
export const labelLink = (code: string) => `${window.location.origin}/l/${code}`;

/** Where a place sits, for the small line under its name. */
export const labelContext = (property: Pick<Property, 'name'>, place: Pick<Place, 'path'>) =>
  [property.name, ...place.path.slice(0, -1)].join(', ');

/**
 * The places to print. Without `rootId`: every place of the property. With it:
 * that place and (unless `only`) everything in it. An archived place prints only
 * when it is the one chosen.
 */
export function placesToLabel(places: readonly Place[], rootId: string | null, only: boolean): Place[] {
  const index = placeIndex(places);
  return places.filter((place) => {
    const chain = lineage(index, place.id);
    const from = rootId === null ? 0 : chain.findIndex((item) => item.id === rootId);
    if (from < 0 || (only && rootId !== null && place.id !== rootId)) return false;
    return chain.slice(rootId === null ? 0 : from + 1).every((item) => item.archivedAt === null);
  });
}
