// What was added from this capture, each press of Add with its own Undo.
import { useState } from 'react';
import { Alert, Box, Button, Link, Stack, Typography } from '@mui/material';
import { usePlatformHost } from '@marinoscar/platform-web/core';
import { Link as RouterLink } from 'react-router-dom';

import { propertyUrl } from '../../properties/tree';
import type { Capture, Proposal } from '../api';
import { count, placeOf, savedName } from '../display';
import { action } from './Shell';
import type { ReviewState } from './useReview';

/** More names than this are folded away. */
const SHOWN = 10;

export function addedOf(capture: Capture, viewerId: string | null | undefined) {
  return capture.accepts
    .filter((accept) => !accept.undoneAt)
    .map((accept) => {
      const items = capture.proposals.filter((each) => accept.proposalIds.includes(each.id) && each.accepted?.acceptId === accept.id);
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
            {by ? `${by} added ` : 'Added '}
            {items.length === 1 ? savedName(items[0]!) : count(items.length, 'item', 'items')}
          </Typography>
          <Names items={items} />
          <Stack direction="row" useFlexGap sx={{ gap: 1.5, flexWrap: 'wrap', mt: 1 }}>
            {where && (
              <Button color="inherit" variant="outlined" component={RouterLink} to={propertyUrl(where.propertyId, where.id)} sx={action}>
                Open {where.path.at(-1)}
              </Button>
            )}
            {r.canAdd && (
              <Button color="inherit" variant="outlined" disabled={r.busy} onClick={() => void r.undo(accept.id)} sx={action}>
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
