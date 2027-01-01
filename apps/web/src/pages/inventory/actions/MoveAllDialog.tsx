import { useState } from 'react';
import { Typography } from '@mui/material';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';

import { PlacePicker, type PlaceSelection } from '../../properties/PlacePicker';
import { placeName } from '../itemApi';
import { ActionDialog } from './ActionDialog';
import type { DialogProps } from './types';
import { useMovement } from './useMovement';

/** Everything directly in one place goes to another, as one change. */
export function MoveAllDialog({ from, onDone, onClose }: DialogProps & { from: { id: string; name: string } }) {
  const { record, saving, failure } = useMovement();
  const [to, setTo] = useState<PlaceSelection | null>(null);
  const same = to?.placeId === from.id;

  const submit = async () => {
    const result = await record('move-all', { fromPlaceId: from.id, toPlaceId: to!.placeId });
    if (!result) return;
    const target = result.movement.lines.find((line) => line.toPlace)?.toPlace;
    onDone({ result, title: `Moved everything to ${target ? placeName(target.path) : 'the new place'}.`, detail: `From ${from.name}` });
  };

  return (
    <ActionDialog
      title={`Move everything in ${from.name}`}
      submitLabel="Move everything"
      submitIcon={<ArrowForwardIcon />}
      incomplete={!to?.placeId || same}
      saving={saving}
      failure={failure?.message}
      onSubmit={() => void submit()}
      onClose={onClose}
    >
      <PlacePicker label="To" value={to} onChange={setTo} autoFocus />
      <Typography variant="body2" color={same ? 'warning.main' : 'text.secondary'}>
        {same ? 'It is already there.' : 'What is directly here moves. Places inside stay where they are.'}
      </Typography>
    </ActionDialog>
  );
}
