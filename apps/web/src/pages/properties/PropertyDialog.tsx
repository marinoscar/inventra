import { useState, type FormEvent } from 'react';
import { Alert, Autocomplete, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField } from '@mui/material';

import { NAME_MAX_LENGTH, PROPERTY_KINDS, type Property, type PropertyInput, type PropertyKind } from './api';
import { errorMessage } from './errors';

const TIME_ZONES: string[] = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];

export interface PropertyDialogProps {
  /** Absent when adding. */
  property?: Property;
  /** Rejects to keep the dialog open with the reason. */
  onSubmit: (input: PropertyInput) => Promise<void>;
  onClose: () => void;
}

/** Add or edit one property. Mounted only while open. */
export function PropertyDialog({ property, onSubmit, onClose }: PropertyDialogProps) {
  const [name, setName] = useState(property?.name ?? '');
  const [kind, setKind] = useState<PropertyKind>(property?.kind ?? 'home');
  const [timeZone, setTimeZone] = useState<string | null>(property?.timeZone ?? null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim() || saving) return;
    setSaving(true);
    setError(null);
    try {
      await onSubmit({ name: name.trim(), kind, ...(timeZone ? { timeZone } : {}) });
    } catch (e) {
      setError(errorMessage(e));
      setSaving(false);
    }
  };

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <form onSubmit={submit} noValidate>
        <DialogTitle>{property ? 'Edit property' : 'Add property'}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {error && <Alert severity="error">{error}</Alert>}
            <TextField
              label="Name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoFocus
              required
              slotProps={{ htmlInput: { maxLength: NAME_MAX_LENGTH } }}
            />
            <TextField select label="Type" value={kind} onChange={(e) => setKind(e.target.value as PropertyKind)}>
              {Object.entries(PROPERTY_KINDS).map(([value, label]) => (
                <MenuItem key={value} value={value}>
                  {label}
                </MenuItem>
              ))}
            </TextField>
            <Autocomplete
              options={TIME_ZONES}
              value={timeZone}
              onChange={(_, value) => setTimeZone(value)}
              renderInput={(params) => <TextField {...params} label="Time zone (optional)" />}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} sx={{ minHeight: 44 }}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={!name.trim() || saving} sx={{ minHeight: 44 }}>
            {property ? 'Save' : 'Add property'}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
