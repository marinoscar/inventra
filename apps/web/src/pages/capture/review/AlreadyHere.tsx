// What the photos show that is already kept here (phone-place-review.png): not
// added with the rest, and asked about one by one. The server says which these
// are and how many; this only words it.
import { useState } from 'react';
import { Box, Button, Paper, Stack, Typography } from '@mui/material';

import { Picture } from '../../../pictures/Picture';
import type { HereAction, Proposal } from '../api';
import { count, differs, hereEntries } from '../display';
import { framed } from '../PhotoButton';
import { action } from './Shell';
import type { ReviewState } from './useReview';

/** More than this are folded away. */
const FIRST = 5;

export function AlreadyHere({ r, place }: { r: ReviewState; place: string }) {
  const [all, setAll] = useState(false);
  if (r.here.length === 0) return null;
  const entries = hereEntries(r.here);
  const shown = all || entries.length <= FIRST + 1 ? entries : entries.slice(0, FIRST);
  return (
    <Paper component="section" variant="outlined" aria-labelledby="already-here" sx={{ p: 2, borderRadius: 3, mt: 2 }}>
      <Typography id="already-here" component="h2" sx={{ fontWeight: 700 }}>
        {count(entries.length, 'thing is', 'things are')} already in {place}
      </Typography>
      <Typography color="text.secondary" sx={{ mb: 1 }}>
        {entries.length === 1 ? 'It is not added again. The new photos can be kept with it.' : 'They are not added again. The new photos can be kept with them.'}
      </Typography>
      <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
        {shown.map((proposal) => (
          <Row key={proposal.id} r={r} proposal={proposal} />
        ))}
      </Box>
      {shown.length < entries.length && (
        <Box sx={{ borderTop: 1, borderColor: 'divider', textAlign: 'center', pt: 0.5 }}>
          <Button color="inherit" onClick={() => setAll(true)} sx={{ ...action, color: 'text.secondary' }}>
            {entries.length - shown.length} more already here
          </Button>
        </Box>
      )}
    </Paper>
  );
}

function Row({ r, proposal }: { r: ReviewState; proposal: Proposal }) {
  const here = proposal.alreadyHere!;
  const different = differs(here);
  const photo = r.capture.photos.find((each) => each.id === proposal.photoId);
  const button = (label: string, value: HereAction, quiet = false) => (
    <Button
      variant={quiet ? 'text' : 'outlined'}
      color="inherit"
      disabled={r.busy}
      aria-label={`${label}: ${here.productName}`}
      onClick={() => void r.decide(proposal, value)}
      sx={{ ...action, borderColor: 'divider' }}
    >
      {label}
    </Button>
  );
  return (
    <Box component="li" aria-label={here.productName} sx={{ borderTop: 1, borderColor: 'divider', py: 1.5 }}>
      <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center' }}>
        <Box aria-hidden sx={{ flexShrink: 0 }}>
          <Picture picture={framed(photo, proposal.box)} alt="" use="list" categoryId={proposal.categoryId} retry={false} sx={{ width: 56 }} />
        </Box>
        <Box sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
          <Typography sx={{ fontWeight: 700 }}>{here.productName}</Typography>
          <Typography variant="body2" color={different ? 'warning.main' : 'text.secondary'}>
            {different ? `You have ${here.held} here, the photos show ${here.seen}.` : `You have ${here.held} here`}
          </Typography>
          {different && here.blocked && (
            <Typography variant="body2" color="text.secondary">
              {here.blocked === 'question' ? 'Answer the question about it first.' : 'Still looking at photos. The count can be set when they are done.'}
            </Typography>
          )}
          {proposal.heldElsewhere > 0 && (
            <Typography variant="body2" color="text.secondary">
              You have {proposal.heldElsewhere} in other places
            </Typography>
          )}
        </Box>
      </Box>
      {r.canAdd && (
        <Stack direction="row" useFlexGap sx={{ gap: 1, flexWrap: 'wrap', justifyContent: 'flex-end', mt: 1 }}>
          {different ? (
            <>
              {!here.blocked && button(`Set the count to ${here.seen}`, 'set_count')}
              {here.blocked !== 'question' && button(`Add ${here.toAdd} more`, 'add_more')}
              {button('Leave it', 'leave', true)}
            </>
          ) : (
            <>
              {button('Keep the new photos', 'keep_photos', true)}
              {button('It is another', 'another')}
            </>
          )}
        </Stack>
      )}
    </Box>
  );
}
