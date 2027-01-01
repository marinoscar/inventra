import { useState } from 'react';
import { MenuItem, TextField, Typography } from '@mui/material';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';

import { ActionDialog } from './ActionDialog';
import type { ThingProps } from './MoveDialog';
import { useMovement } from './useMovement';

const REASONS = ['Thrown away', 'Broken', 'Given away', 'Sold', 'Lost'];

/** One tracked thing is no longer here. */
export function DisposeDialog({ assetId, name, onDone, onClose }: ThingProps) {
  const { record, saving, failure } = useMovement();
  const [reason, setReason] = useState(REASONS[0]!);

  const submit = async () => {
    const result = await record('dispose', { assetId, reason });
    if (result) onDone({ result, title: `Got rid of ${name}.`, detail: reason });
  };

  return (
    <ActionDialog
      title={`Get rid of ${name}?`}
      submitLabel="Get rid of it"
      submitIcon={<DeleteOutlineIcon />}
      saving={saving}
      failure={failure?.message}
      onSubmit={() => void submit()}
      onClose={onClose}
    >
      <TextField select label="What happened" value={reason} onChange={(event) => setReason(event.target.value)} fullWidth>
        {REASONS.map((each) => (
          <MenuItem key={each} value={each} sx={{ minHeight: 44 }}>
            {each}
          </MenuItem>
        ))}
      </TextField>
      <Typography variant="body2" color="text.secondary">
        Its history is kept.
      </Typography>
    </ActionDialog>
  );
}
