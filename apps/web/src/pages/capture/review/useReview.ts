// Everything a review screen works with: the capture, what is ticked and looked
// at, what is typed, and what the person can do.
import { usePlatformHost } from '@marinoscar/platform-web/core';

import type { Capture } from '../api';
import { isAddable, isOpen } from '../display';
import { usePlaces } from '../usePlaces';
import { useCommands } from './useCommands';
import { useDrafts } from './useDrafts';
import { useLabelPhotos } from './useLabelPhotos';
import { useSelection } from './useSelection';

export function useReview(capture: Capture, show: (capture: Capture) => void) {
  const { viewer } = usePlatformHost();
  const places = usePlaces();

  const proposals = capture.proposals.filter((each) => each.status !== 'rejected');
  const open = proposals.filter(isOpen);
  // The API takes nothing into an archived item, so those wait for the person too.
  const addable = open.filter(isAddable);

  const selection = useSelection(capture.proposals, open, addable);
  const drafts = useDrafts();
  const commands = useCommands({ capture, show, open, selection, drafts });
  const { sendLabel, labelOf } = useLabelPhotos(show);
  const { startEditing: _startEditing, drop: _drop, ...typed } = drafts;

  return {
    capture,
    show,
    places,
    canAdd: viewer.hasPermission('inventory:write'),
    canPlace: viewer.hasPermission('places:write'),
    proposals,
    open,
    addable,
    ...selection,
    ...typed,
    ...commands,
    sendLabel,
    labelOf,
  };
}

export type ReviewState = ReturnType<typeof useReview>;
