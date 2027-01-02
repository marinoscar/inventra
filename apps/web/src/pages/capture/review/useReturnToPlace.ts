// After the last of a capture begun from a place is added, or decided under
// "already here", back to that place, where it is said with Undo (phone-place.png).
import { usePlatformHost } from '@marinoscar/platform-web/core';
import { useNavigate } from 'react-router-dom';

import { leaveAdded } from '../../inventory/added';
import { propertyUrl } from '../../properties/tree';
import { undoAccept, type Capture } from '../api';
import { isOpen } from '../display';
import { isFromPlace } from '../fromPlace';
import type { Places } from '../usePlaces';

export interface Accepted {
  capture: Capture;
  acceptId: string;
  /** What was done, such as "Added 3 things". */
  title: string;
  placeId: string | null;
}

export function useReturnToPlace(before: Capture, places: Places) {
  const { api } = usePlatformHost();
  const navigate = useNavigate();

  return ({ capture, acceptId, title, placeId }: Accepted) => {
    // Something still waits, or this was not begun from a place: the review stays.
    if (!placeId || !isFromPlace(capture.id) || capture.proposals.some(isOpen)) return;
    const known = places.options.find((option) => option.placeId === placeId);
    const from = known ?? (before.place?.id === placeId ? { propertyId: before.place.propertyId, name: before.place.path.at(-1)! } : null);
    if (!from) return;
    leaveAdded({
      pageId: placeId,
      title,
      detail: `In ${from.name}.`,
      undone: 'Nothing of that was kept.',
      undo: () => undoAccept(api, capture.id, acceptId),
    });
    navigate(propertyUrl(from.propertyId, placeId), { replace: true });
  };
}
