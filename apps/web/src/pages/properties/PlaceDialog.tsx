import { useState, type FormEvent } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField } from '@mui/material';

import { DESCRIPTION_MAX_LENGTH, NAME_MAX_LENGTH, PLACE_KINDS, type PlaceKind } from './api';
import { errorMessage } from './errors';
import { ExtraDetailsFields, filledDetails, type ExtraDetail } from './ExtraDetailsFields';

export interface PlaceValues {
  name: string;
  kind: PlaceKind;
  /** The chosen "Inside" option; only meaningful with `parents`. */
  parent: string;
  /** Only with `withDetails`. */
  description: string | null;
  extraDetails: ExtraDetail[];
}

export interface PlaceDialogProps {
  title: string;
  submitLabel: string;
  initial?: Partial<PlaceValues>;
  /** Where the new place goes, when the person may choose it. */
  parents?: readonly { value: string; label: string }[];
  /** Rejects to keep the dialog open with the reason. */
  /** Also edit the description and extra details. */
  withDetails?: boolean;
  onSubmit: (values: PlaceValues) => Promise<void>;
  onClose: () => void;
}

/** Add or rename one place. Mounted only while open. */
export function PlaceDialog({ title, submitLabel, initial, parents, withDetails, onSubmit, onClose }: PlaceDialogProps) {
  const [name, setName] = useState(initial?.name ?? '');
  const [kind, setKind] = useState<PlaceKind>(initial?.kind ?? 'room');
  const [parent, setParent] = useState(initial?.parent ?? parents?.[0]?.value ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [extraDetails, setExtraDetails] = useState<ExtraDetail[]>(initial?.extraDetails ?? []);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    // The dialog is a portal: without this, a form that holds a PlacePicker would submit too.
    event.stopPropagation();
    if (!name.trim() || saving) return;
    setSaving(true);
    setError(null);
    try {
      await onSubmit({ name: name.trim(), kind, parent, description: description.trim() || null, extraDetails: filledDetails(extraDetails) });
    } catch (e) {
      setError(errorMessage(e));
      setSaving(false);
    }
  };

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <form onSubmit={submit} noValidate>
        <DialogTitle>{title}</DialogTitle>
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
            <TextField select label="Type" value={kind} onChange={(e) => setKind(e.target.value as PlaceKind)}>
              {Object.entries(PLACE_KINDS).map(([value, label]) => (
                <MenuItem key={value} value={value}>
                  {label}
                </MenuItem>
              ))}
            </TextField>
            {parents && (
              <TextField select label="Inside" value={parent} onChange={(e) => setParent(e.target.value)}>
                {parents.map((option) => (
                  <MenuItem key={option.value} value={option.value}>
                    {option.label}
                  </MenuItem>
                ))}
              </TextField>
            )}
            {withDetails && (
              <>
                <TextField
                  label="Description"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  multiline
                  minRows={2}
                  slotProps={{ htmlInput: { maxLength: DESCRIPTION_MAX_LENGTH } }}
                />
                <ExtraDetailsFields rows={extraDetails} onChange={setExtraDetails} />
              </>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} sx={{ minHeight: 44 }}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={!name.trim() || saving} sx={{ minHeight: 44 }}>
            {submitLabel}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
