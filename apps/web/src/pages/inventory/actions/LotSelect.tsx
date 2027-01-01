import { MenuItem, TextField } from '@mui/material';

import type { Lot } from '../itemApi';
import { lotLabel } from './lots';

export interface LotSelectProps {
  label: string;
  lots: Lot[];
  value: string;
  onChange: (lotId: string) => void;
  helperText?: string;
}

/** Which of the places it is in. */
export function LotSelect({ label, lots, value, onChange, helperText }: LotSelectProps) {
  return (
    <TextField select label={label} value={value} onChange={(event) => onChange(event.target.value)} helperText={helperText} fullWidth>
      {lots.map((lot) => (
        <MenuItem key={lot.id} value={lot.id} sx={{ minHeight: 44, whiteSpace: 'normal' }}>
          {lotLabel(lot, lots)}
        </MenuItem>
      ))}
    </TextField>
  );
}
