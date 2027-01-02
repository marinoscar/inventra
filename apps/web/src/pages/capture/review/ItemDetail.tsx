// One of many, opened: its photos, its question, what is known, and what to do.
import { Box, Button, Stack, Typography } from '@mui/material';

import { Picture } from '../../../pictures/Picture';
import type { Proposal } from '../api';
import { isReading, needsYou, photoNumber } from '../display';
import { framed, PhotoButton } from '../PhotoButton';
import { LabelStatus } from '../QuestionCard';
import { Facts } from './Facts';
import { ProposalWeb } from './ProposalWeb';
import { Doubt, EditButton, Fields, Question, RejectButton } from './parts';
import { action } from './Shell';
import type { ReviewState } from './useReview';

export function ItemDetail({ r, proposal }: { r: ReviewState; proposal: Proposal }) {
  const { capture } = r;
  const main = capture.photos.find((each) => each.id === proposal.photoId);
  const editing = r.openId === proposal.id;
  const move = (photoId: string) => {
    r.setFailure(null);
    r.setMoving(photoId);
  };
  return (
    <Stack spacing={2}>
      <Box sx={{ width: '100%', maxWidth: 180, alignSelf: 'center' }}>
        <Picture picture={framed(main, proposal.box)} alt={`Photo of ${proposal.name}`} use="card" categoryId={proposal.categoryId} retry={false} sx={{ borderRadius: '16px' }} />
      </Box>
      {proposal.photos.length > 1 && (
        <Box role="group" aria-label={`Photos of ${proposal.name}`} sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, justifyContent: 'center' }}>
          {proposal.photos.map(({ photoId, box }) => {
            const photo = capture.photos.find((each) => each.id === photoId);
            if (!photo) return null;
            return (
              <PhotoButton
                key={photoId}
                photo={photo}
                box={box}
                size={48}
                label={`Photo ${photoNumber(capture, photoId)} of ${proposal.name}. Move this photo`}
                onClick={() => move(photoId)}
              />
            );
          })}
        </Box>
      )}
      {proposal.photos.length === 1 && capture.photos.length > 1 && (
        <Button color="inherit" onClick={() => move(proposal.photos[0]!.photoId)} sx={{ ...action, alignSelf: 'center', textDecoration: 'underline' }}>
          Move this photo
        </Button>
      )}
      {needsYou(proposal) && !editing && <Question r={r} proposal={proposal} stacked />}
      {!proposal.question && <LabelStatus label={r.labelOf(proposal)} />}
      {isReading(proposal) && (
        <Typography role="status" color="text.secondary">
          Reading the photos again
        </Typography>
      )}
      {editing ? (
        <Box>
          <Fields r={r} proposal={proposal} />
        </Box>
      ) : (
        <>
          <Doubt r={r} proposal={proposal} />
          <Facts capture={capture} proposal={proposal} />
          <ProposalWeb r={r} proposal={proposal} />
          <Stack direction="row" useFlexGap sx={{ gap: 1.5, flexWrap: 'wrap' }}>
            <EditButton r={r} proposal={proposal} />
            <RejectButton r={r} proposal={proposal} />
          </Stack>
        </>
      )}
    </Stack>
  );
}
