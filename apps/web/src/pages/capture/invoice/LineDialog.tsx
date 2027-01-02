// One line: what came from the document, what is only suggested, its place, and
// "Do not add".
import { useState } from 'react';
import { Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, Stack, TextField, Typography, useMediaQuery, useTheme } from '@mui/material';

import type { Proposal, ProposalPatch } from '../api';
import { WhereField, type WhereValue } from '../WhereField';
import type { Places } from '../usePlaces';
import type { ReviewState } from '../review/useReview';
import { LineLookup } from './LineLookup';
import { howMany, money } from './words';

function Detail({ label, value, from }: { label: string; value: string; from: 'Receipt' | 'Suggested' | 'Worked out' }) {
  return (
    <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', gap: 1, py: 1, borderBottom: 1, borderColor: 'divider' }}>
      <Typography color="text.secondary">{label}</Typography>
      <Stack direction="row" sx={{ alignItems: 'center', gap: 1, minWidth: 0 }}>
        <Typography sx={{ fontWeight: 700, overflowWrap: 'anywhere' }}>{value}</Typography>
        <Chip size="small" label={from} color={from === 'Receipt' ? 'primary' : 'default'} variant="outlined" />
      </Stack>
    </Stack>
  );
}

export function LineDialog({
  r,
  proposal,
  currency,
  places,
  onClose,
  onSave,
  onRemove,
}: {
  r: ReviewState;
  proposal: Proposal;
  currency: string | null;
  places: Places;
  onClose: () => void;
  onSave: (patch: ProposalPatch) => void;
  onRemove: () => void;
}) {
  const theme = useTheme();
  const phone = useMediaQuery(theme.breakpoints.down('sm'));
  const [name, setName] = useState(proposal.name);
  const [quantity, setQuantity] = useState(String(proposal.quantity));
  const [where, setWhere] = useState<WhereValue>({ placeId: proposal.placeId, unresolved: false });
  const line = proposal.line!;
  const from = (field: string) => (line.likely.includes(field) ? 'Suggested' : 'Receipt');
  const save = () => {
    const patch: ProposalPatch = {
      ...(name.trim() && name.trim() !== proposal.name ? { name: name.trim() } : {}),
      ...(Number(quantity) > 0 && Number(quantity) !== proposal.quantity ? { quantity: Number(quantity) } : {}),
      ...(where.placeId !== proposal.placeId ? { placeId: where.placeId } : {}),
    };
    if (Object.keys(patch).length) onSave(patch);
    onClose();
  };
  return (
    <Dialog open onClose={onClose} fullScreen={phone} fullWidth maxWidth="sm">
      <DialogTitle>{proposal.name}</DialogTitle>
      <DialogContent>
        <Typography color="text.secondary" sx={{ mb: 1 }}>
          Printed: {line.text}
        </Typography>
        <Detail label="How many" value={howMany(proposal)} from={line.reason ? 'Worked out' : 'Receipt'} />
        {line.reason && (
          <Typography variant="body2" color="text.secondary">
            {line.reason}
          </Typography>
        )}
        {proposal.brand && <Detail label="Brand" value={proposal.brand} from={from('brand')} />}
        {proposal.model && <Detail label="Model" value={proposal.model} from={from('model')} />}
        {Object.entries(proposal.attributes).map(([key, value]) => (
          <Detail key={key} label={key} value={String(value)} from={from(key)} />
        ))}
        {proposal.extraDetails.map((each) => (
          <Detail key={each.label} label={each.label} value={each.value} from={from(each.label)} />
        ))}
        {line.amount !== null && <Detail label="Price" value={money(line.amount, currency)} from="Receipt" />}
        <LineLookup r={r} proposal={proposal} where="detail" />
        <Box sx={{ display: 'grid', gap: 2, mt: 2 }}>
          <TextField label="Name" value={name} onChange={(event) => setName(event.target.value)} />
          <TextField label="How many" type="number" value={quantity} onChange={(event) => setQuantity(event.target.value)} />
          <WhereField label="Where does it go? (optional)" places={places} value={where} onChange={setWhere} known={proposal.place} />
        </Box>
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap', p: 2 }}>
        <Button color="inherit" onClick={onRemove} sx={{ minHeight: 44, mr: 'auto' }}>
          Do not add
        </Button>
        <Button color="inherit" onClick={onClose} sx={{ minHeight: 44 }}>
          Cancel
        </Button>
        <Button variant="contained" onClick={save} disabled={where.unresolved} sx={{ minHeight: 44 }}>
          Looks right
        </Button>
      </DialogActions>
    </Dialog>
  );
}
