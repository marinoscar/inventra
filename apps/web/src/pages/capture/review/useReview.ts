// Everything a review screen works with: the capture, what is ticked and looked
// at, what is typed, and what the person can do.
import { usePlatformHost } from '@marinoscar/platform-web/core';

import type { Capture } from '../api';
import { isAddable, isOpen, needsYou } from '../display';
import { usePlaces } from '../usePlaces';
import { useCommands } from './useCommands';
import { useDrafts } from './useDrafts';
import { useLabelPhotos } from './useLabelPhotos';
import { useReturnToPlace } from './useReturnToPlace';
import { useSelection } from './useSelection';

export function useReview(capture: Capture, show: (capture: Capture) => void) {
  const { viewer } = usePlatformHost();
  const places = usePlaces();

  const proposals = capture.proposals.filter((each) => each.status !== 'rejected');
  // What is already here is not added with the rest: it is asked about on its own.
  const undecided = proposals.filter(isOpen);
  // One with a question is asked that first: it is not yet settled what it is.
  const here = undecided.filter((each) => each.alreadyHere && !needsYou(each));
  // Bought before and not put away: a question, so adding all never decides it.
  const bought = undecided.filter((each) => each.boughtBefore && each.status === 'ready' && !here.includes(each));
  const open = undecided.filter((each) => !here.includes(each) && !bought.includes(each));
  // The API takes nothing into an archived item, so those wait for the person too.
  const addable = open.filter(isAddable);

  const selection = useSelection(capture.proposals, open, addable);
  const drafts = useDrafts();
  const returnToPlace = useReturnToPlace(capture, places);
  const commands = useCommands({ capture, show, open, selection, drafts, onAdded: returnToPlace });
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
    here,
    bought,
    addable,
    ...selection,
    ...typed,
    ...commands,
    sendLabel,
    labelOf,
  };
}

export type ReviewState = ReturnType<typeof useReview>;
