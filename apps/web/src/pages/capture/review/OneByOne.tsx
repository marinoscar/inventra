// One thing on the screen at a time (phone-review-one.png): questions first,
// then the rest, and Skip.
import { useState } from 'react';
import { Box, Button, LinearProgress, Stack, Typography } from '@mui/material';
import CheckIcon from '@mui/icons-material/Check';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';

import { Picture } from '../../../pictures/Picture';
import type { Proposal } from '../api';
import { isAddable, needsYou, photoNumber } from '../display';
import { framed } from '../PhotoButton';
import { LabelStatus } from '../QuestionCard';
import { Facts } from './Facts';
import { Notices } from './Notices';
import { Doubt, Fields, Mover, Question } from './parts';
import { action, big, BottomBar, PageHeader, Shell } from './Shell';
import type { ReviewState } from './useReview';

interface Step {
  id: string;
  /** It had a question when it was queued, and is counted with the questions. */
  question: boolean;
}

const steps = (proposals: Proposal[]): Step[] => {
  const questions = proposals.filter(needsYou);
  return [...questions, ...proposals.filter((each) => !needsYou(each))].map((each) => ({ id: each.id, question: needsYou(each) }));
};

export function OneByOne({ r, onBack }: { r: ReviewState; onBack: () => void }) {
  const { capture } = r;
  const [queue, setQueue] = useState(() => steps(r.open));
  const [at, setAt] = useState(0);

  // What turns up while the photos are still read goes to the end.
  const fresh = r.open.filter((each) => !queue.some((step) => step.id === each.id));
  if (fresh.length) setQueue([...queue, ...steps(fresh)]);

  // One already decided, here or by someone else, is passed over.
  let index = at;
  while (index < queue.length && !r.open.some((each) => each.id === queue[index]!.id)) index += 1;
  const step = queue[index];
  const proposal = r.open.find((each) => each.id === step?.id);
  const next = () => {
    r.setOpenId(null);
    setAt(index + 1);
  };
  // An answer may be followed by the next question about the same thing: stay for it.
  const answer = async (optionId: string) => {
    const after = await r.answer(proposal!, optionId);
    if (after && !after.proposals.some((each) => each.id === proposal!.id && each.question)) next();
  };

  if (!step || !proposal) {
    return (
      <Shell>
        <PageHeader title="That was all of them" back={onBack} />
        <Notices r={r} />
        <Typography color="text.secondary" sx={{ mb: 2 }}>
          Go back to the list to add what is ready.
        </Typography>
        <Button variant="contained" onClick={onBack} sx={action}>
          Back to the list
        </Button>
      </Shell>
    );
  }

  const phase = queue.filter((each) => each.question === step.question);
  const number = phase.findIndex((each) => each.id === step.id) + 1;
  const main = capture.photos.find((each) => each.id === proposal.photoId);
  const photo = proposal.photoId && photoNumber(capture, proposal.photoId);
  const editing = r.openId === proposal.id;
  const ready = isAddable(proposal);

  return (
    <Shell>
      <Box sx={{ maxWidth: 640, mx: 'auto' }}>
        <PageHeader title={`${step.question ? 'Question' : 'Item'} ${number} of ${phase.length}`} back={onBack} actions={<Button color="inherit" onClick={onBack} sx={{ ...action, display: { xs: 'none', sm: 'inline-flex' } }}>Back to the list</Button>} />
        <LinearProgress
          variant="determinate"
          value={(100 * number) / phase.length}
          aria-label={step.question ? 'Questions' : 'Items'}
          aria-valuetext={`${number} of ${phase.length}`}
          sx={{ height: 8, borderRadius: 4, mb: 2.5, bgcolor: 'action.selected' }}
        />
        <Notices r={r} />
        <Box sx={{ display: 'flex', gap: 2, alignItems: 'center', mb: 2 }}>
          <Picture picture={framed(main, proposal.box)} alt={`Photo of ${proposal.name}`} use="list" categoryId={proposal.categoryId} retry={false} sx={{ width: 96 }} />
          <Box sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
            <Typography variant="h6" component="h2">
              {proposal.name}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {[photo ? `Photo ${photo}` : null, proposal.labelText ? `On the label: ${proposal.labelText}` : null].filter(Boolean).join('. ')}
            </Typography>
          </Box>
        </Box>
        <Stack spacing={2}>
          {editing ? (
            <Box>
              <Fields r={r} proposal={proposal} />
            </Box>
          ) : (
            <>
              {needsYou(proposal) && <Question r={r} proposal={proposal} stacked onAnswer={(optionId) => void answer(optionId)} />}
              {!proposal.question && <LabelStatus label={r.labelOf(proposal)} />}
              <Doubt r={r} proposal={proposal} />
              <Facts capture={capture} proposal={proposal} />
            </>
          )}
          {ready && r.canAdd && !editing && (
            <Button variant="contained" startIcon={<CheckIcon />} disabled={r.busy} onClick={() => void r.add([proposal.id]).then((done) => done && next())} sx={big}>
              Add this one
            </Button>
          )}
        </Stack>
        <BottomBar>
          <Button variant="outlined" color="inherit" disabled={r.busy} onClick={() => void r.reject(proposal).then((done) => done && next())} sx={{ ...big, flex: '1 1 auto', px: 1.5, whiteSpace: 'nowrap' }}>
            Do not add
          </Button>
          <Button variant="outlined" color="inherit" startIcon={<EditOutlinedIcon />} aria-expanded={editing} onClick={() => (editing ? r.setOpenId(null) : r.edit(proposal))} sx={{ ...big, flex: '1 1 auto', px: 1.5, whiteSpace: 'nowrap' }}>
            Edit
          </Button>
          <Button variant="outlined" color="inherit" onClick={next} sx={{ ...big, flex: '1 1 auto', px: 1.5, whiteSpace: 'nowrap' }}>
            Skip
          </Button>
        </BottomBar>
        <Mover r={r} />
      </Box>
    </Shell>
  );
}
