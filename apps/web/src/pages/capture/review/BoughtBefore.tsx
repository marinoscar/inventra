// A photo of something already bought (phone-put-away-photo.png): it is asked
// whether these are the ones with no place, before anything is added.
import { useState } from 'react';
import { Box, Button, MenuItem, Paper, Stack, TextField, Typography } from '@mui/material';

import { Picture } from '../../../pictures/Picture';
import type { Proposal } from '../api';
import { Tag } from '../Chip';
import { dayLabel } from '../display';
import { framed } from '../PhotoButton';
import { WhereField } from '../WhereField';
import { AddedList } from './AddedList';
import { Notices } from './Notices';
import { big, card, PageHeader, Shell } from './Shell';
import type { ReviewState } from './useReview';

type From = NonNullable<Proposal['boughtBefore']>['purchases'][number];

const fromName = ({ seller, purchasedOn }: From) =>
  [seller ?? 'A purchase', purchasedOn ? dayLabel(`${purchasedOn}T00:00:00`) : null].filter(Boolean).join(', ');

function BoughtCard({ r, proposal }: { r: ReviewState; proposal: Proposal }) {
  const { move, add, purchases } = proposal.boughtBefore!;
  const [chosen, setChosen] = useState(0);
  const from = purchases[chosen] ?? purchases[0]!;
  const bought = purchases.some((each) => each.purchaseId);
  const placed = Boolean(proposal.placeId ?? r.place.placeId);
  const main = r.capture.photos.find((each) => each.id === proposal.photoId);
  return (
    <Paper component="section" aria-label={`Bought before: ${proposal.name}`} sx={{ ...card, mb: 2, backgroundImage: 'none' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, pb: 2, borderBottom: 1, borderColor: 'divider' }}>
        <Box aria-hidden sx={{ flexShrink: 0 }}>
          <Picture picture={framed(main, proposal.box)} alt="" use="list" categoryId={proposal.categoryId} retry={false} sx={{ width: 56 }} />
        </Box>
        <Box sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
          <Typography sx={{ fontWeight: 700 }}>{proposal.name}</Typography>
          <Typography variant="body2" color="text.secondary">
            {proposal.quantity} in the {proposal.photos.length > 1 ? 'photos' : 'photo'}
          </Typography>
        </Box>
        <Typography sx={{ fontWeight: 800, fontSize: '1.4rem' }}>{proposal.quantity}</Typography>
      </Box>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 2, pt: 2 }}>
        <Typography component="h2" sx={{ fontWeight: 700 }}>
          Are these the {move} you {bought ? 'bought' : 'already have'}?
        </Typography>
        <Tag tone="warning">Needs you</Tag>
      </Box>
      <Typography color="text.secondary">
        {from.purchaseId ? `From ${fromName(from)}. ` : ''}They have no place yet.{add > 0 ? ` ${add} more would be added.` : ''}
      </Typography>
      {purchases.length > 1 && (
        <TextField select label="From which purchase" value={chosen} onChange={(event) => setChosen(Number(event.target.value))} fullWidth sx={{ mt: 1.5 }}>
          {purchases.map((each, index) => (
            <MenuItem key={each.purchaseId ?? 'none'} value={index} sx={{ minHeight: 44, whiteSpace: 'normal' }}>
              {each.purchaseId ? fromName(each) : 'No purchase'} ({each.quantity})
            </MenuItem>
          ))}
        </TextField>
      )}
      {r.canAdd && (
        <Stack spacing={1.25} sx={{ mt: 2 }}>
          <Button variant="contained" disabled={r.busy || !placed} onClick={() => void r.sayBought(proposal, 'here', from.purchaseId)} sx={big}>
            Yes, put those {move} here
          </Button>
          <Button variant="outlined" color="inherit" disabled={r.busy} onClick={() => void r.sayBought(proposal, 'more')} sx={{ ...big, borderColor: 'divider' }}>
            No, these are {proposal.quantity} more
          </Button>
          {!placed && <Typography color="warning.main">Say where they are first.</Typography>}
        </Stack>
      )}
    </Paper>
  );
}

/** Among other things found: each one that has to be asked about. */
export function BoughtSection({ r }: { r: ReviewState }) {
  if (r.bought.length === 0 || (r.proposals.length === 1 && r.bought.length === 1)) return null;
  return (
    <>
      {r.bought.map((proposal) => (
        <BoughtCard key={proposal.id} r={r} proposal={proposal} />
      ))}
    </>
  );
}

/** The one thing in the photo was bought before. */
export function BoughtOne({ r, one }: { r: ReviewState; one: Proposal }) {
  const { capture } = r;
  const { move, add, waiting } = one.boughtBefore!;
  const held = one.product?.held ?? waiting;
  const rows = [
    ['You have now', `${held}`],
    [`After "put those ${move} here"`, `${held + add}${move === waiting ? ', all in a place' : ''}`],
    [`After "${one.quantity} more"`, `${held + one.quantity}`],
  ] as const;
  const photo = capture.photos.find((each) => each.id === one.photoId) ?? capture.photos[0];
  return (
    <Shell>
      <Box sx={{ px: { xs: 2, sm: 0 }, maxWidth: 560, mx: 'auto' }}>
        <PageHeader title={`${capture.photos.length} ${capture.photos.length === 1 ? 'photo' : 'photos'}`} />
        <Notices r={r} />
        <AddedList r={r} />
        {photo && <Picture picture={photo.picture} alt="The photo" use="card" sx={{ borderRadius: '16px', mb: 2 }} />}
        <BoughtCard r={r} proposal={one} />
        <WhereField label="Where are they?" places={r.places} value={r.place} onChange={r.setWhere} known={capture.place} />
        <Box component="dl" sx={{ m: 0, mt: 2 }}>
          {rows.map(([label, value]) => (
            <Box key={label} sx={{ display: 'flex', justifyContent: 'space-between', gap: 2, py: 1.5, borderTop: 1, borderColor: 'divider' }}>
              <Typography component="dt" color="text.secondary">
                {label}
              </Typography>
              <Typography component="dd" sx={{ m: 0, fontWeight: 700, textAlign: 'right' }}>
                {value}
              </Typography>
            </Box>
          ))}
        </Box>
      </Box>
    </Shell>
  );
}
