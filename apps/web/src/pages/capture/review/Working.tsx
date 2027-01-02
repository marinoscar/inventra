// The photos are still being read: how far it is, what was found, and that the
// person can leave (phone-working.png).
import { Box, Button, LinearProgress, List, ListItem, Typography } from '@mui/material';
import { useNavigate } from 'react-router-dom';

import { Picture } from '../../../pictures/Picture';
import type { Capture, Proposal } from '../api';
import { Tag } from '../Chip';
import { count, photoNumber } from '../display';
import { framed } from '../PhotoButton';
import { AddedList } from './AddedList';
import { Notices } from './Notices';
import { big, BottomBar, card, PageHeader, Shell } from './Shell';
import type { ReviewState } from './useReview';

/** Photos shown before the rest is only counted. */
const THUMBS = 3;
/** Things listed before the rest is only counted. */
const FOUND = 20;

export function Working({ r, onReview }: { r: ReviewState; onReview: () => void }) {
  const { capture } = r;
  const navigate = useNavigate();
  const { donePhotos, totalPhotos, found } = capture.progress;
  const photos = count(totalPhotos, 'photo', 'photos');
  const progress = `${donePhotos} of ${totalPhotos} done. ${count(found, 'thing', 'things')} found so far.`;
  const shown = capture.photos.length > THUMBS + 1 ? capture.photos.slice(0, THUMBS) : capture.photos;
  const more = capture.photos.length - shown.length;
  return (
    <Shell>
      <PageHeader title={photos} />
      <Box sx={{ maxWidth: 640 }}>
        <Box aria-hidden sx={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 1, mb: 3 }}>
          {shown.map((each) => (
            <Picture key={each.id} picture={each.picture} alt="" use="list" retry={false} sx={{ width: '100%', borderRadius: '14px' }} />
          ))}
          {more > 0 && (
            <Box sx={{ aspectRatio: '1 / 1', borderRadius: '14px', bgcolor: 'action.selected', display: 'grid', placeItems: 'center', fontWeight: 700 }}>+{more}</Box>
          )}
        </Box>
        <Typography variant="h5" component="h2">
          Looking at your photos
        </Typography>
        <Typography role="status" color="text.secondary" sx={{ mt: 1, mb: 2 }}>
          {progress}
        </Typography>
        <LinearProgress
          variant="determinate"
          value={totalPhotos ? Math.round((100 * donePhotos) / totalPhotos) : 0}
          aria-label="Photos looked at"
          aria-valuetext={`${donePhotos} of ${totalPhotos}`}
          sx={{ height: 8, borderRadius: 4, bgcolor: 'action.selected' }}
        />
        <Box sx={{ ...card, bgcolor: 'action.hover', mt: 2.5 }}>
          <Typography component="h2" sx={{ fontWeight: 700, mb: 0.5 }}>
            You can leave now
          </Typography>
          <Typography color="text.secondary">
            {totalPhotos === 1 ? 'Your photo is uploaded' : `All ${totalPhotos} photos are uploaded`}, so it keeps going without you. We tell you when it is done, and it waits in To
            review.
          </Typography>
        </Box>
        <Box sx={{ mt: 2 }}>
          <Notices r={r} />
        </Box>
        {/* Added while the rest is read: it stays, with its Undo. */}
        <AddedList r={r} />
        {r.proposals.length > 0 && <Found capture={capture} proposals={r.proposals} />}
        <BottomBar>
          {r.open.length > 0 && (
            <Button variant="outlined" color="inherit" onClick={onReview} sx={{ ...big, px: 3, flexShrink: 0 }}>
              Review {r.open.length} now
            </Button>
          )}
          <Button variant="contained" onClick={() => navigate('/review')} sx={{ ...big, flex: 1 }}>
            Leave it running
          </Button>
        </BottomBar>
      </Box>
    </Shell>
  );
}

function Found({ capture, proposals }: { capture: Capture; proposals: Proposal[] }) {
  return (
    <Box component="section" aria-labelledby="found" sx={{ mt: 1 }}>
      <Typography id="found" component="h2" sx={{ fontWeight: 700, mb: 1 }}>
        Found so far
      </Typography>
      <List disablePadding>
        {proposals.slice(0, FOUND).map((proposal) => {
          const main = capture.photos.find((each) => each.id === proposal.photoId);
          const number = proposal.photoId && photoNumber(capture, proposal.photoId);
          const line = [number ? `Photo ${number}` : null, proposal.product ? `You have ${proposal.product.held}` : null].filter(Boolean).join('. ');
          return (
            <ListItem key={proposal.id} disableGutters sx={{ gap: 2, py: 1.5, borderTop: 1, borderColor: 'divider' }}>
              <Box aria-hidden sx={{ flexShrink: 0 }}>
                <Picture picture={framed(main, proposal.box)} alt="" use="list" categoryId={proposal.categoryId} retry={false} />
              </Box>
              <Box sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
                <Typography sx={{ fontWeight: 700 }}>{proposal.name}</Typography>
                <Typography variant="body2" color="text.secondary">
                  {line}
                </Typography>
              </Box>
              {!proposal.productId && proposal.quantity === 1 ? <Tag tone="neutral">New</Tag> : <Typography sx={{ fontWeight: 800 }}>{proposal.quantity}</Typography>}
            </ListItem>
          );
        })}
      </List>
      {proposals.length > FOUND && (
        <Typography color="text.secondary" sx={{ py: 1, textAlign: 'center' }}>
          {proposals.length - FOUND} more
        </Typography>
      )}
    </Box>
  );
}
