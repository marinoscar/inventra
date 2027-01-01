import { useState, type FormEvent } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography } from '@mui/material';

import type { Place } from './api';
import { errorMessage } from './errors';
import { PlacePicker, type PlaceSelection } from './PlacePicker';

export interface MovePlaceDialogProps {
  place: Place;
  onSubmit: (target: PlaceSelection) => Promise<void>;
  onClose: () => void;
}

/** Move a place, with everything inside it, to another place or property. */
export function MovePlaceDialog({ place, onSubmit, onClose }: MovePlaceDialogProps) {
  const [target, setTarget] = useState<PlaceSelection | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!target || saving) return;
    setSaving(true);
    setError(null);
    try {
      await onSubmit(target);
    } catch (e) {
      setError(errorMessage(e));
      setSaving(false);
    }
  };

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <form onSubmit={submit} noValidate>
        <DialogTitle>Move {place.name}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {error && <Alert severity="error">{error}</Alert>}
            <Typography color="text.secondary">Everything inside moves with it.</Typography>
            <PlacePicker label="Move to" value={target} onChange={setTarget} allowTopLevel disabledBranchId={place.id} />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} sx={{ minHeight: 44 }}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={!target || saving} sx={{ minHeight: 44 }}>
            Move
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
