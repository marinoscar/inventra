import AddIcon from '@mui/icons-material/Add';
import CloseIcon from '@mui/icons-material/Close';
import { Button, FormHelperText, IconButton, Stack, TextField } from '@mui/material';
import { EXTRA_DETAIL_LIMITS } from '@app/shared';

export interface ExtraDetail {
  label: string;
  value: string;
}

/** The rows worth sending: both halves filled in. The API checks the rest. */
export const filledDetails = (rows: ExtraDetail[]) =>
  rows.map((row) => ({ label: row.label.trim(), value: row.value.trim() })).filter((row) => row.label && row.value);

/** "Lockable: yes" rows: the label and value of anything else worth keeping. */
export function ExtraDetailsFields({ rows, onChange, error }: { rows: ExtraDetail[]; onChange: (rows: ExtraDetail[]) => void; error?: string }) {
  return (
    <>
      {rows.map((detail, index) => (
        <Stack key={index} direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          {(['label', 'value'] as const).map((key) => (
            <TextField
              key={key}
              label={key === 'label' ? `Detail ${index + 1}` : `Value ${index + 1}`}
              value={detail[key]}
              onChange={(event) => onChange(rows.map((each, i) => (i === index ? { ...each, [key]: event.target.value } : each)))}
              fullWidth
              slotProps={{ htmlInput: { maxLength: EXTRA_DETAIL_LIMITS[key] } }}
            />
          ))}
          <IconButton aria-label={`Remove detail ${index + 1}`} onClick={() => onChange(rows.filter((_, i) => i !== index))} sx={{ width: 44, height: 44 }}>
            <CloseIcon />
          </IconButton>
        </Stack>
      ))}
      {error && <FormHelperText error>{error}</FormHelperText>}
      <Button
        color="inherit"
        startIcon={<AddIcon />}
        disabled={rows.length >= EXTRA_DETAIL_LIMITS.count}
        onClick={() => onChange([...rows, { label: '', value: '' }])}
        sx={{ minHeight: 44, alignSelf: 'flex-start' }}
      >
        Add a detail
      </Button>
    </>
  );
}
