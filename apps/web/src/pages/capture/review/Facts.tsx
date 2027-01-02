// What is known about one proposal, as label and value rows.
import { Box, Typography } from '@mui/material';
import { CATEGORIES } from '@app/shared';

import { attributeRows, dateLabel } from '../../inventory/itemApi';
import type { Capture, Proposal } from '../api';
import { placeOf } from '../display';

export function factsOf(capture: Capture, proposal: Proposal): Array<{ label: string; value: string }> {
  const made = [proposal.brand, proposal.model].filter(Boolean).join(' ');
  return [
    { label: 'Category', value: CATEGORIES.find((each) => each.id === proposal.categoryId)?.label ?? 'Not set' },
    { label: 'How many', value: `${proposal.quantity}` },
    ...(proposal.product ? [{ label: 'You have', value: `${proposal.product.held}` }] : []),
    { label: 'Place', value: placeOf(proposal, capture)?.path.join(', ') ?? 'No place yet' },
    { label: 'Brand and model', value: made },
    ...attributeRows(proposal).map(({ label, value }) => ({ label, value })),
    ...proposal.extraDetails,
    { label: 'Good for', value: proposal.usedFor ?? '' },
    { label: 'Best by', value: proposal.expiresOn ? dateLabel(proposal.expiresOn) : '' },
  ].filter((row) => row.value);
}

export function Facts({ capture, proposal }: { capture: Capture; proposal: Proposal }) {
  return (
    <Box component="dl" sx={{ m: 0 }}>
      {factsOf(capture, proposal).map((row, index) => (
        <Box key={`${row.label}-${index}`} sx={{ display: 'flex', justifyContent: 'space-between', gap: 2, py: 1.5, borderTop: 1, borderColor: 'divider' }}>
          <Typography component="dt" color="text.secondary">
            {row.label}
          </Typography>
          <Typography component="dd" sx={{ m: 0, fontWeight: 700, textAlign: 'right', overflowWrap: 'anywhere', minWidth: 0 }}>
            {row.value}
          </Typography>
        </Box>
      ))}
    </Box>
  );
}
