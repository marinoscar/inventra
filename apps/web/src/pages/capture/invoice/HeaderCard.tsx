// "Where it came from": the purchase as read, each value to put right. A value
// that is not on the document is empty and says so.
import { useEffect, useState } from 'react';
import { Alert, Box, Chip, Paper, Stack, TextField, Typography } from '@mui/material';

import type { DocumentHeader, DocumentInfo } from '../api';
import { card } from '../review/Shell';
import { money } from './words';

const FIELDS: Array<{ key: keyof DocumentHeader; label: string; type?: 'date' | 'number' }> = [
  { key: 'seller', label: 'Seller' },
  { key: 'purchasedOn', label: 'Bought', type: 'date' },
  { key: 'returnBy', label: 'Return by', type: 'date' },
  { key: 'orderNumber', label: 'Order number' },
  { key: 'invoiceNumber', label: 'Invoice number' },
  { key: 'total', label: 'Total', type: 'number' },
];

function Field({ field, value, onSave }: { field: (typeof FIELDS)[number]; value: string | number | null; onSave: (value: string | number | null) => void }) {
  const [text, setText] = useState(value === null ? '' : String(value));
  useEffect(() => setText(value === null ? '' : String(value)), [value]);
  const save = () => {
    const typed = text.trim();
    const next = typed === '' ? null : field.type === 'number' ? Number(typed) : typed;
    if (next !== value && !(typeof next === 'number' && Number.isNaN(next))) onSave(next);
  };
  return (
    <TextField
      label={field.label}
      type={field.type ?? 'text'}
      value={text}
      placeholder="Not on the document"
      onChange={(event) => setText(event.target.value)}
      onBlur={save}
      slotProps={{ inputLabel: { shrink: true } }}
      fullWidth
    />
  );
}

export function HeaderCard({ info, onSave }: { info: DocumentInfo | DocumentHeader; onSave: (patch: Partial<DocumentHeader>) => void }) {
  const read = 'edited' in info ? info : null;
  return (
    <Paper variant="outlined" sx={card}>
      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', gap: 1, flexWrap: 'wrap', mb: 2 }}>
        <Typography variant="h6" component="h2">
          Where it came from
        </Typography>
        {read && read.edited.length === 0 && <Chip size="small" color="primary" variant="outlined" label="All read from the document" />}
      </Stack>
      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, minmax(0, 1fr))' } }}>
        {FIELDS.map((field) => (
          <Field key={field.key} field={field} value={info[field.key]} onSave={(value) => onSave({ [field.key]: value })} />
        ))}
      </Box>
      {read?.difference != null && (
        <Alert severity="warning" sx={{ mt: 2 }}>
          The lines, tax and shipping come to {money(read.sum, read.currency)}, {money(Math.abs(read.difference), read.currency)} {read.difference > 0 ? 'less' : 'more'} than the total.
        </Alert>
      )}
      {read?.dateInFuture && (
        <Alert severity="warning" sx={{ mt: 2 }}>
          The date is in the future. Check it.
        </Alert>
      )}
    </Paper>
  );
}
