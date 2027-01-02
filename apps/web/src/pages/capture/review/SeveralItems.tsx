// Several things in one photo: numbered boxes on it and a row for each.
import { useState } from 'react';
import { Alert, Box, Button, Paper, Stack, Typography } from '@mui/material';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import PlaceOutlinedIcon from '@mui/icons-material/PlaceOutlined';

import type { Proposal } from '../api';
import { count, isDoubtful, needsYou } from '../display';
import { ProposalRow } from '../ProposalRow';
import { LabelStatus } from '../QuestionCard';
import { WhereField } from '../WhereField';
import { AddedList } from './AddedList';
import { BatchNotices, Notices } from './Notices';
import { AddButton, Doubt, EditButton, Fields, Question, RejectButton, Retake } from './parts';
import { ResultPhoto } from './ResultPhoto';
import { action, big, BottomBar, card, PageHeader, Shell, useIsPhone } from './Shell';
import { placeSummary } from './summary';
import type { ReviewState } from './useReview';

export function SeveralItems({ r }: { r: ReviewState }) {
  const { capture } = r;
  const phone = useIsPhone();
  const [placeOpen, setPlaceOpen] = useState(false);
  const { path, subtitle } = placeSummary(r);
  const ids = r.addable.map((each) => each.id);
  const addButton = (
    <AddButton
      r={r}
      ids={ids}
      label={`Add ${ids.length} ready ${ids.length === 1 ? 'item' : 'items'}`}
      icon={!phone}
      sx={phone ? { ...big, flex: 1 } : undefined}
    />
  );
  const choose = (proposal: Proposal) => {
    const next = r.selected === proposal.id ? null : proposal.id;
    r.setSelected(next);
    if (next && proposal.photoId) r.setPhotoId(proposal.photoId);
  };

  /** One question at a time: the chosen one's, else the first that waits. */
  const asking = r.open.find((each) => each.id === r.selected && needsYou(each)) ?? r.open.find(needsYou);
  // On a phone what needs the person comes first; on a desktop the numbers run in order.
  const listed = phone ? [...r.open].sort((a, b) => Number(needsYou(b)) - Number(needsYou(a)) || a.position - b.position) : r.open;
  const things = count(r.proposals.length, 'thing', 'things');
  const title = phone ? `${things} found` : `${things} found in ${capture.photos.length > 1 ? 'these photos' : 'this photo'}`;

  const under = (proposal: Proposal) =>
    r.openId === proposal.id ? (
      <Box sx={{ pt: 2 }}>
        <Fields r={r} proposal={proposal} />
      </Box>
    ) : (
      <Stack spacing={1.5} sx={{ pt: 1.5 }}>
        {phone && <Question r={r} proposal={proposal} />}
        {!proposal.question && <LabelStatus label={r.labelOf(proposal)} />}
        <Stack direction="row" useFlexGap sx={{ gap: 1.5, flexWrap: 'wrap' }}>
          <EditButton r={r} proposal={proposal} />
          <RejectButton r={r} proposal={proposal} />
        </Stack>
      </Stack>
    );

  const list = (
    <Box component="ul" aria-label="What I found" sx={{ listStyle: 'none', m: 0, p: 0 }}>
      {listed.map((proposal) => (
        <ProposalRow
          key={proposal.id}
          proposal={proposal}
          photo={capture.photos.find((each) => each.id === proposal.photoId)}
          selected={r.selected === proposal.id}
          compact={phone}
          onSelect={() => choose(proposal)}
          error={r.marked[proposal.id]}
          unsaved={r.dirty(proposal) && !(r.openId === proposal.id && r.selected === proposal.id)}
          actions={r.openId !== proposal.id && isDoubtful(proposal) && <Doubt r={r} proposal={proposal} />}
        >
          {under(proposal)}
        </ProposalRow>
      ))}
    </Box>
  );

  const putIn = <WhereField label="Put them in" places={r.places} value={r.place} onChange={r.setWhere} known={capture.place} />;

  return (
    <Shell>
      <PageHeader
        title={title}
        subtitle={phone ? undefined : subtitle}
        actions={
          !phone && (
            <>
              <Retake />
              {addButton}
            </>
          )
        }
      />
      <Notices r={r} />
      <BatchNotices r={r} />
      <AddedList r={r} />
      {!r.canAdd && (
        <Alert severity="info" sx={{ mb: 2 }}>
          You can check what was found, but not add it.
        </Alert>
      )}
      {phone ? (
        <>
          <ResultPhoto r={r} />
          <Box sx={{ mt: 2 }}>{list}</Box>
          <Box sx={{ borderTop: 1, borderColor: 'divider', pt: 1.5 }}>
            {placeOpen || !path || r.place.unresolved ? (
              putIn
            ) : (
              <Button color="inherit" startIcon={<PlaceOutlinedIcon />} aria-label={`Put them in: ${path.join(', ')}. Change`} onClick={() => setPlaceOpen(true)} sx={{ ...action, color: 'text.secondary' }}>
                {path.join(', ')}
              </Button>
            )}
          </Box>
          <BottomBar>
            <Button
              variant="outlined"
              color="inherit"
              startIcon={<EditOutlinedIcon />}
              aria-expanded={Boolean(r.openId)}
              onClick={() => (r.openId ? r.setOpenId(null) : r.edit(r.open.find((each) => each.id === r.selected) ?? r.open[0]!))}
              sx={{ ...big, px: 3 }}
            >
              Edit
            </Button>
            {addButton}
          </BottomBar>
        </>
      ) : (
        <Box sx={{ display: 'grid', gap: 3, alignItems: 'start', gridTemplateColumns: { xs: '1fr', md: 'minmax(0, 6fr) minmax(0, 5fr)' } }}>
          <Stack spacing={3} sx={{ minWidth: 0 }}>
            <ResultPhoto r={r} />
            {asking && r.openId !== asking.id && <Question r={r} proposal={asking} />}
          </Stack>
          <Paper variant="outlined" sx={{ ...card, minWidth: 0 }}>
            <Typography variant="h6" component="h2" sx={{ mb: 2 }}>
              What I found
            </Typography>
            {list}
            <Box sx={{ borderTop: 1, borderColor: 'divider', pt: 3 }}>{putIn}</Box>
          </Paper>
        </Box>
      )}
    </Shell>
  );
}
