// Which captures were begun from a place's own page, so that adding them leads
// back there, also after leaving and coming back. Only where to go next; the
// server knows nothing of it.
import { APP_SLUG } from '@app/shared';

const KEY = `${APP_SLUG}.capture.fromPlace`;
const KEPT = 20;

function read(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(value) ? value.filter((each): each is string => typeof each === 'string') : [];
  } catch {
    return [];
  }
}

export function rememberFromPlace(captureId: string) {
  try {
    localStorage.setItem(KEY, JSON.stringify([captureId, ...read().filter((each) => each !== captureId)].slice(0, KEPT)));
  } catch {
    // Storage is blocked: the review simply stays where it is.
  }
}

export const isFromPlace = (captureId: string) => read().includes(captureId);
