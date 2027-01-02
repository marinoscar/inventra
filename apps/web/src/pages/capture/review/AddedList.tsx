// What was added from this capture, each press of Add with its own Undo. An
// answer to "already here" is kept by the server the same way, and said here.
import { useState } from 'react';
import { Alert, Box, Button, Link, Stack, Typography } from '@mui/material';
import { usePlatformHost } from '@marinoscar/platform-web/core';
import { Link as RouterLink } from 'react-router-dom';

import { propertyUrl } from '../../properties/tree';
import type { BoughtAction, Capture, HereAction, Proposal } from '../api';
import { count, isOpen, placeOf, savedName } from '../display';
import { action } from './Shell';
import type { ReviewState } from './useReview';

/** More names than this are folded away. */
const SHOWN = 10;

/** "Another" is worth taking back while it waits, "Leave it" while it is set aside. */
const stillStands = (action: HereAction | BoughtAction | null, proposal: Proposal) =>
  (action === 'another' && isOpen(proposal)) || (action === 'leave' && proposal.status === 'rejected');

/** One line for an answer to "already here". */
const ANSWERED: Record<HereAction | BoughtAction, (proposal: Proposal, quantity: number | null) => string> = {
  bought_here: (p, quantity) => `Put ${quantity} ${savedName(p)} here`,
  bought_more: (p, quantity) => `Added ${quantity} more of ${savedName(p)}`,
  keep_photos: (p) => `Kept the new photos with ${savedName(p)}`,
  set_count: (p, quantity) => `Set the count of ${savedName(p)} to ${quantity}`,
  add_more: (p, quantity) => `Added ${quantity} more of ${savedName(p)}`,
  leave: (p) => `Left ${savedName(p)} as it is`,
  another: (p) => `${savedName(p)} is another one`,
};

export function addedOf(capture: Capture, viewerId: string | null | undefined) {
  return capture.accepts
    .filter((accept) => !accept.undoneAt)
    .map((accept) => {
      // "It is another" and "Leave it" add nothing, so their things say no accept.
      const items = capture.proposals.filter(
        (each) => accept.proposalIds.includes(each.id) && (each.accepted?.acceptId === accept.id || stillStands(accept.action, each)),
      );
      const where = items.map((each) => placeOf(each, capture)).find(Boolean);
      const by = items[0]?.decidedBy;
      return { accept, items, where, by: by && by.id !== viewerId ? (by.name ?? 'someone else') : null };
    })
    .filter((each) => each.items.length > 0);
}

export function AddedList({ r }: { r: ReviewState }) {
  const { viewer } = usePlatformHost();
  return (
    <>
      {addedOf(r.capture, viewer.userId).map(({ accept, items, where, by }) => (
        <Alert key={accept.id} severity="success" sx={{ mb: 2, '& .MuiAlert-message': { minWidth: 0, flex: 1 } }}>
          <Typography sx={{ fontWeight: 700 }}>
            {accept.action ? (
              ANSWERED[accept.action](items[0]!, accept.quantity)
            ) : (
              <>
                {by ? `${by} added ` : 'Added '}
                {items.length === 1 ? savedName(items[0]!) : count(items.length, 'item', 'items')}
              </>
            )}
          </Typography>
          {!accept.action && <Names items={items} />}
          <Stack direction="row" useFlexGap sx={{ gap: 1.5, flexWrap: 'wrap', mt: 1 }}>
            {where && !accept.action && (
              <Button color="inherit" variant="outlined" component={RouterLink} to={propertyUrl(where.propertyId, where.id)} sx={action}>
                Open {where.path.at(-1)}
              </Button>
            )}
            {r.canAdd && (
              <Button color="inherit" variant="outlined" disabled={r.busy} aria-label={accept.action ? `Undo: ${ANSWERED[accept.action](items[0]!, accept.quantity)}` : undefined} onClick={() => void r.undo(accept.id)} sx={action}>
                Undo
              </Button>
            )}
          </Stack>
        </Alert>
      ))}
    </>
  );
}

function Names({ items }: { items: Proposal[] }) {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, SHOWN);
  return (
    <Box>
      <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
        {shown.map((item) => (
          <li key={item.id}>
            <Link
              component={RouterLink}
              to={item.accepted!.assetIds[0] ? `/inventory/assets/${item.accepted!.assetIds[0]}` : `/inventory/products/${item.accepted!.productId}`}
              color="inherit"
              sx={{ display: 'inline-flex', alignItems: 'center', minHeight: 44 }}
            >
              {savedName(item)}
            </Link>
          </li>
        ))}
      </Box>
      {items.length > shown.length && (
        <Button color="inherit" onClick={() => setAll(true)} sx={action}>
          {items.length - shown.length} more
        </Button>
      )}
    </Box>
  );
}
