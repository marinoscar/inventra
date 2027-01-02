// "How to find it": the words search and the assistant find a product by
// (looks, what it is good for, other names, the text on its label). Shown on the
// screens of a saved item, and corrected there through `PATCH /products/:id`.
import { useState, type FormEvent } from 'react';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, TextField, Typography } from '@mui/material';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import { usePlatformHost } from '@marinoscar/platform-web/core';

import { Card } from './Card';
import { saveErrors, updateProduct, type FieldErrors, type Product } from './itemApi';

const action = { minHeight: 44 } as const;

export interface FindCardProps {
  product: Product;
  canEdit: boolean;
  onSaved: () => void;
}

export function FindCard({ product, canEdit, onSaved }: FindCardProps) {
  const [editing, setEditing] = useState(false);
  const rows = [
    { label: 'Looks like', value: product.looks },
    { label: 'Good for', value: product.usedFor },
    { label: 'Also called', value: product.alsoCalled?.join(', ') },
    { label: 'Text on the label', value: product.labelText },
  ].filter((row) => row.value);
  if (rows.length === 0 && !canEdit) return null;

  return (
    <Card title="How to find it">
      {rows.length === 0 && (
        <Typography color="text.secondary" sx={{ pt: 2 }}>
          Say how it looks or what else you call it, so it is easier to find.
        </Typography>
      )}
      <Box component="dl" sx={{ m: 0 }}>
        {rows.map((row) => (
          <Box key={row.label} sx={{ py: 1.25, borderBottom: 1, borderColor: 'divider' }}>
            <Typography component="dt" variant="body2" color="text.secondary">
              {row.label}
            </Typography>
            <Typography component="dd" sx={{ m: 0, fontWeight: 600, overflowWrap: 'anywhere', whiteSpace: 'pre-line' }}>
              {row.value}
            </Typography>
          </Box>
        ))}
      </Box>
      {canEdit && (
        <Button variant="outlined" color="inherit" startIcon={<EditOutlinedIcon />} aria-label="Edit how to find it" onClick={() => setEditing(true)} sx={{ ...action, mt: 2 }}>
          Edit
        </Button>
      )}
      {editing && <FindDialog product={product} onSaved={onSaved} onClose={() => setEditing(false)} />}
    </Card>
  );
}

const listed = (text: string) =>
  text
    .split(',')
    .map((each) => each.trim())
    .filter(Boolean);

/** Only what differs is sent. The limits are the API's. */
function FindDialog({ product, onSaved, onClose }: { product: Product; onSaved: () => void; onClose: () => void }) {
  const { api } = usePlatformHost();
  const [looks, setLooks] = useState(product.looks ?? '');
  const [usedFor, setUsedFor] = useState(product.usedFor ?? '');
  const [alsoCalled, setAlsoCalled] = useState((product.alsoCalled ?? []).join(', '));
  const [labelText, setLabelText] = useState(product.labelText ?? '');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    const text = (value: string) => value.trim() || null;
    const patch: Record<string, unknown> = {};
    if (text(looks) !== (product.looks ?? null)) patch.looks = text(looks);
    if (text(usedFor) !== (product.usedFor ?? null)) patch.usedFor = text(usedFor);
    if (listed(alsoCalled).join(', ') !== (product.alsoCalled ?? []).join(', ')) patch.alsoCalled = listed(alsoCalled);
    if (text(labelText) !== (product.labelText ?? null)) patch.labelText = text(labelText);
    if (Object.keys(patch).length === 0) return onClose();
    setSaving(true);
    setErrors({});
    setFailure(null);
    try {
      await updateProduct(api, product.id, { updatedAt: product.updatedAt, ...patch });
      onSaved();
      onClose();
    } catch (e) {
      const { fields, message } = saveErrors(e);
      setErrors(fields);
      // An error in one of the other names is reported by its position.
      const other = Object.entries(fields).find(([path]) => path.startsWith('alsoCalled'));
      setFailure(message ?? (other ? `Also called: ${other[1]}` : null));
      setSaving(false);
    }
  };

  const field = (key: string, label: string, value: string, set: (next: string) => void, max: number, extra = {}) => (
    <TextField
      label={label}
      value={value}
      onChange={(event) => set(event.target.value)}
      error={Boolean(errors[key])}
      helperText={errors[key]}
      fullWidth
      slotProps={{ htmlInput: { maxLength: max } }}
      {...extra}
    />
  );

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <form onSubmit={submit} noValidate>
        <DialogTitle>How to find it</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {failure && <Alert severity="error">{failure}</Alert>}
            {field('looks', 'Looks like', looks, setLooks, 500)}
            {field('usedFor', 'Good for', usedFor, setUsedFor, 500)}
            {field('alsoCalled', 'Also called (separate with commas)', alsoCalled, setAlsoCalled, 1600)}
            {field('labelText', 'Text on the label', labelText, setLabelText, 1000, { multiline: true, minRows: 2 })}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} sx={action}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={saving} sx={action}>
            Save
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
