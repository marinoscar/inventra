import { useState } from 'react';
import { TextField, Typography } from '@mui/material';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';

import { PlacePicker, type PlaceSelection } from '../../properties/PlacePicker';
import { amount, placeName } from '../itemApi';
import type { MovementResult } from '../movementApi';
import { ActionDialog } from './ActionDialog';
import { LotSelect } from './LotSelect';
import { totalNow } from './messages';
import { QuantityField } from './QuantityField';
import type { DialogProps, LotDialogProps } from './types';
import { useMovement } from './useMovement';

/** Where the server says it went. */
function arrivedAt(result: MovementResult): string {
  const line = result.movement.lines.find((each) => each.delta > 0 && each.toPlace) ?? result.movement.lines.find((each) => each.toPlace);
  return line?.toPlace ? placeName(line.toPlace.path) : 'the new place';
}

export function MoveDialog({ product, lots, onDone, onClose }: LotDialogProps) {
  const { record, saving, failure } = useMovement();
  const [lotId, setLotId] = useState(lots[0]!.id);
  const [now, setNow] = useState<Record<string, number>>({});
  const current = lots.map((lot) => ({ ...lot, quantity: now[lot.id] ?? lot.quantity }));
  const lot = current.find((each) => each.id === lotId)!;
  // All of it, unless a number is given.
  const [typed, setTyped] = useState<string | null>(null);
  const quantity = typed ?? String(lot.quantity);
  const [to, setTo] = useState<PlaceSelection | null>(null);
  const count = Number(quantity);
  const same = to !== null && to.placeId === lot.place?.id;

  if (failure?.available !== undefined && now[lotId] !== failure.available) setNow({ ...now, [lotId]: failure.available });

  const submit = async () => {
    const result = await record('move', { lotId, toPlaceId: to!.placeId, quantity: count });
    if (!result) return;
    const arrived = result.movement.lines.find((each) => each.delta > 0) ?? result.movement.lines.find((each) => each.toPlace);
    const at = arrivedAt(result);
    onDone({
      result,
      title: `Moved ${amount(result.movement.quantity, product.unit)} to ${at}.${totalNow(result, product.unit, 'in total')}`,
      detail: arrived && `${at} has ${amount(arrived.balanceAfter, product.unit)}`,
    });
  };

  return (
    <ActionDialog
      title="Move"
      submitLabel={count > 0 ? `Move ${quantity}` : 'Move'}
      submitIcon={<ArrowForwardIcon />}
      incomplete={!(count > 0) || !to?.placeId || same}
      saving={saving}
      failure={failure?.message}
      onSubmit={() => void submit()}
      onClose={onClose}
    >
      <QuantityField label="How many" value={quantity} onChange={setTyped} suffix={`of ${lot.quantity}`} />
      <LotSelect
        label="From"
        lots={current}
        value={lotId}
        onChange={(id) => {
          setLotId(id);
          setTyped(null);
        }}
      />
      {/* Focused as the form opens, so the places are already listed. */}
      <PlacePicker label="To" value={to} onChange={setTo} autoFocus />
      <Typography variant="body2" color={same ? 'warning.main' : 'text.secondary'}>
        {same ? 'It is already there.' : `The total stays ${amount(product.totalQuantity, product.unit)}.`}
      </Typography>
    </ActionDialog>
  );
}

export interface ThingProps extends DialogProps {
  assetId: string;
  name: string;
  /** Where it is now. */
  from: { id: string; name: string } | null;
}

/** One tracked thing is moved whole. */
export function MoveThingDialog({ assetId, name, from, onDone, onClose }: ThingProps) {
  const { record, saving, failure } = useMovement();
  const [to, setTo] = useState<PlaceSelection | null>(null);
  const same = to !== null && to.placeId === from?.id;

  const submit = async () => {
    const result = await record('move', { assetId, toPlaceId: to!.placeId });
    if (result) onDone({ result, title: `Moved to ${arrivedAt(result)}.`, detail: name });
  };

  return (
    <ActionDialog
      title={`Move ${name}`}
      submitLabel="Move"
      submitIcon={<ArrowForwardIcon />}
      incomplete={!to?.placeId || same}
      saving={saving}
      failure={failure?.message}
      onSubmit={() => void submit()}
      onClose={onClose}
    >
      <TextField label="From" value={from?.name ?? 'No place yet'} slotProps={{ input: { readOnly: true } }} fullWidth />
      <PlacePicker label="To" value={to} onChange={setTo} autoFocus />
      {same && (
        <Typography variant="body2" color="warning.main">
          It is already there.
        </Typography>
      )}
    </ActionDialog>
  );
}
