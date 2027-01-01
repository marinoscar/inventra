import { useState } from 'react';
import { TextField } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';

import { PlacePicker, type PlaceSelection } from '../../properties/PlacePicker';
import { amount, categoryOf } from '../itemApi';
import { ActionDialog } from './ActionDialog';
import { lotHas, totalNow } from './messages';
import { QuantityField } from './QuantityField';
import type { ActionProduct, DialogProps } from './types';
import { useMovement } from './useMovement';

export function AddDialog({ product, place: start, onDone, onClose }: DialogProps & { product: ActionProduct; place: PlaceSelection | null }) {
  const { record, saving, failure } = useMovement();
  const [quantity, setQuantity] = useState('1');
  const [place, setPlace] = useState(start);
  const [expiresOn, setExpiresOn] = useState('');
  const count = Number(quantity);
  const expires = categoryOf(product.categoryId)?.expires === true;

  const submit = async () => {
    const result = await record('receive', {
      productId: product.id,
      placeId: place?.placeId ?? null,
      quantity: count,
      ...(expires && expiresOn ? { expiresOn } : {}),
    });
    if (!result) return;
    onDone({
      result,
      title: `Added ${amount(result.movement.quantity, product.unit)}.${totalNow(result, product.unit, 'in total')}`,
      detail: lotHas(result, result.movement.lines[0]?.lotId, product.unit),
    });
  };

  return (
    <ActionDialog
      title="Add"
      submitLabel={count > 0 ? `Add ${quantity}` : 'Add'}
      submitIcon={<AddIcon />}
      incomplete={!(count > 0)}
      saving={saving}
      failure={failure?.message}
      onSubmit={() => void submit()}
      onClose={onClose}
    >
      <QuantityField label="How many" value={quantity} onChange={setQuantity} />
      <PlacePicker label="Place" value={place} onChange={setPlace} />
      {expires && (
        <TextField
          label="Expires"
          type="date"
          value={expiresOn}
          onChange={(event) => setExpiresOn(event.target.value)}
          fullWidth
          slotProps={{ inputLabel: { shrink: true } }}
        />
      )}
    </ActionDialog>
  );
}
