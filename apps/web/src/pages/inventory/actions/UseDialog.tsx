import { useState } from 'react';
import { Typography } from '@mui/material';
import RemoveIcon from '@mui/icons-material/Remove';

import { amount } from '../itemApi';
import { ActionDialog } from './ActionDialog';
import { LotSelect } from './LotSelect';
import { lotPlace, pickedBecause } from './lots';
import { lotHas, totalNow } from './messages';
import { QuantityField } from './QuantityField';
import type { LotDialogProps } from './types';
import { useMovement } from './useMovement';

export function UseDialog({ product, lots, onDone, onClose }: LotDialogProps) {
  const { record, saving, failure } = useMovement();
  const [lotId, setLotId] = useState(lots[0]!.id);
  const [quantity, setQuantity] = useState('1');
  /** What the server said is there, where the screen knew otherwise. */
  const [now, setNow] = useState<Record<string, number>>({});
  const current = lots.map((lot) => ({ ...lot, quantity: now[lot.id] ?? lot.quantity }));
  const lot = current.find((each) => each.id === lotId)!;
  const count = Number(quantity);

  const submit = async () => {
    const result = await record('use', { lotId, quantity: count });
    if (!result) return;
    onDone({ result, title: `Used ${amount(result.movement.quantity, product.unit)}.${totalNow(result, product.unit, 'left')}`, detail: lotHas(result, lotId, product.unit) });
  };
  // The server's word on what is there replaces what this form was opened with.
  if (failure?.available !== undefined && now[lotId] !== failure.available) setNow({ ...now, [lotId]: failure.available });

  return (
    <ActionDialog
      title="Use"
      submitLabel={count > 0 ? `Use ${quantity}` : 'Use'}
      submitIcon={<RemoveIcon />}
      incomplete={!(count > 0)}
      saving={saving}
      failure={failure?.message}
      onSubmit={() => void submit()}
      onClose={onClose}
    >
      <QuantityField label="How many" value={quantity} onChange={setQuantity} />
      <LotSelect label="From" lots={current} value={lotId} onChange={setLotId} helperText={pickedBecause(lot, current)} />
      {count > 0 && count <= lot.quantity && (
        <Typography variant="body2" color="text.secondary">
          {lot.place ? lotPlace(lot) : 'This'} goes from {amount(lot.quantity, product.unit)} to {amount(Math.round((lot.quantity - count) * 1000) / 1000, product.unit)}.
        </Typography>
      )}
    </ActionDialog>
  );
}
