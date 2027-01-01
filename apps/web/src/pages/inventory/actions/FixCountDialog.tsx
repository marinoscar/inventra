import { useState } from 'react';
import { Typography } from '@mui/material';
import CheckIcon from '@mui/icons-material/Check';

import { amount } from '../itemApi';
import { ActionDialog } from './ActionDialog';
import { LotSelect } from './LotSelect';
import { lotHas, totalNow } from './messages';
import { QuantityField } from './QuantityField';
import type { LotDialogProps } from './types';
import { useMovement } from './useMovement';

export function FixCountDialog({ product, lots, onDone, onClose }: LotDialogProps) {
  const { record, saving, failure } = useMovement();
  const [lotId, setLotId] = useState(lots[0]!.id);
  const lot = lots.find((each) => each.id === lotId)!;
  const [typed, setTyped] = useState<string | null>(null);
  const counted = typed ?? String(lot.quantity);
  const valid = counted.trim() !== '' && Number(counted) >= 0;
  const difference = Math.round((Number(counted) - lot.quantity) * 1000) / 1000;

  const submit = async () => {
    const result = await record('adjust', { lotId, countedQuantity: Number(counted) });
    if (!result) return;
    onDone({ result, title: `Count saved.${totalNow(result, product.unit, 'in total')}`, detail: lotHas(result, lotId, product.unit) });
  };

  return (
    <ActionDialog
      title="Fix count"
      submitLabel="Save count"
      submitIcon={<CheckIcon />}
      incomplete={!valid}
      saving={saving}
      failure={failure?.message}
      onSubmit={() => void submit()}
      onClose={onClose}
    >
      <QuantityField label="You counted" value={counted} onChange={setTyped} min={0} autoFocus />
      <LotSelect
        label="In"
        lots={lots}
        value={lotId}
        onChange={(id) => {
          setLotId(id);
          setTyped(null);
        }}
      />
      {valid && (
        <Typography variant="body2" color="text.secondary">
          {difference === 0
            ? 'That is what is recorded. It is saved as checked today.'
            : `Recorded as a correction of ${amount(Math.abs(difference), product.unit)} ${difference < 0 ? 'less' : 'more'}. Nothing is overwritten.`}
        </Typography>
      )}
    </ActionDialog>
  );
}
