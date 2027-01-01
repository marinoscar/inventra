import { IconButton, InputAdornment, TextField, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import RemoveIcon from '@mui/icons-material/Remove';

export interface QuantityFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** The lowest the minus button goes. */
  min?: number;
  /** "of 4" */
  suffix?: string;
  autoFocus?: boolean;
}

/** A number that can be typed or stepped with minus and plus. */
export function QuantityField({ label, value, onChange, min = 1, suffix, autoFocus }: QuantityFieldProps) {
  const step = (by: number) => onChange(String(Math.max(min, Math.round(((Number(value) || 0) + by) * 1000) / 1000)));
  const button = { width: 44, height: 44 } as const;
  return (
    <TextField
      label={label}
      type="number"
      value={value}
      autoFocus={autoFocus}
      fullWidth
      onFocus={(event) => event.target.select()}
      onChange={(event) => onChange(event.target.value)}
      slotProps={{
        htmlInput: { min: 0, step: 'any', inputMode: 'decimal' },
        input: {
          endAdornment: (
            <InputAdornment position="end">
              {suffix && (
                <Typography color="text.secondary" sx={{ mr: 1, whiteSpace: 'nowrap' }}>
                  {suffix}
                </Typography>
              )}
              <IconButton aria-label="One less" color="primary" onClick={() => step(-1)} sx={button}>
                <RemoveIcon />
              </IconButton>
              <IconButton aria-label="One more" color="primary" onClick={() => step(1)} sx={button}>
                <AddIcon />
              </IconButton>
            </InputAdornment>
          ),
        },
      }}
    />
  );
}
