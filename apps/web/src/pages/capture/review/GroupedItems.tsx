// Several things in several photos: each item a card with its photos.
import { Alert, Box, Stack, Typography } from '@mui/material';

import { count, isDoubtful } from '../display';
import { ItemCard } from '../ItemCard';
import { LabelStatus } from '../QuestionCard';
import { WhereField } from '../WhereField';
import { AddedList } from './AddedList';
import { BatchNotices, Notices } from './Notices';
import { AddButton, Doubt, EditButton, Fields, LoosePhotos, Mover, Question, RejectButton, Retake } from './parts';
import { big, BottomBar, PageHeader, Shell, useIsPhone } from './Shell';
import { placeSummary } from './summary';
import type { ReviewState } from './useReview';

export function GroupedItems({ r }: { r: ReviewState }) {
  const { capture } = r;
  const phone = useIsPhone();
  const { subtitle } = placeSummary(r);
  // These cards have a tick to take an item out.
  const ids = r.addable.filter((each) => !r.skipped.includes(each.id)).map((each) => each.id);
  const addButton = <AddButton r={r} ids={ids} label={`Add ${ids.length} ready`} sx={phone ? { ...big, flex: 1 } : undefined} />;
  return (
    <Shell>
      <PageHeader
        title={`${count(capture.photos.length, 'photo', 'photos')}, ${count(r.proposals.length, 'thing', 'things')}`}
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
      <Typography color="text.secondary" sx={{ mb: 2 }}>
        Photos of the same thing are together. Wrong? Hold a photo and move it.
      </Typography>
      <Notices r={r} />
      <BatchNotices r={r} />
      <AddedList r={r} />
      {!r.canAdd && (
        <Alert severity="info" sx={{ mb: 2 }}>
          You can check what was found, but not add it.
        </Alert>
      )}
      <Box component="ul" aria-label="What I found" sx={{ m: 0, p: 0, display: 'grid', gap: 1.5, alignItems: 'start', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' } }}>
        {r.open.map((proposal) => {
          const expanded = r.selected === proposal.id;
          const blocked = !r.addable.includes(proposal);
          return (
            <ItemCard
              key={proposal.id}
              capture={capture}
              proposal={proposal}
              checked={!blocked && !r.skipped.includes(proposal.id)}
              blocked={blocked}
              onCheck={(checked) => r.setSkipped((all) => (checked ? all.filter((each) => each !== proposal.id) : [...all, proposal.id]))}
              expanded={expanded}
              onExpand={() => r.setSelected(expanded ? null : proposal.id)}
              onPhoto={(next) => {
                r.setFailure(null);
                r.setMoving(next);
              }}
              error={r.marked[proposal.id]}
              unsaved={r.dirty(proposal) && !(r.openId === proposal.id && expanded)}
            >
              {proposal.question && r.openId !== proposal.id && (
                <Box sx={{ mt: 2 }}>
                  <Question r={r} proposal={proposal} embedded />
                </Box>
              )}
              {!proposal.question && r.labelOf(proposal).state && (
                <Box sx={{ mt: 1.5 }}>
                  <LabelStatus label={r.labelOf(proposal)} />
                </Box>
              )}
              {r.openId !== proposal.id && isDoubtful(proposal) && (
                <Box sx={{ mt: 1.5 }}>
                  <Doubt r={r} proposal={proposal} />
                </Box>
              )}
              {expanded && (
                <Box sx={{ mt: 2 }}>
                  {r.openId === proposal.id ? (
                    <Fields r={r} proposal={proposal} />
                  ) : (
                    <Stack direction="row" useFlexGap sx={{ gap: 1.5, flexWrap: 'wrap' }}>
                      <EditButton r={r} proposal={proposal} />
                      <RejectButton r={r} proposal={proposal} />
                    </Stack>
                  )}
                </Box>
              )}
            </ItemCard>
          );
        })}
      </Box>
      <LoosePhotos r={r} />
      <Box sx={{ mt: 3 }}>
        <WhereField label="Put them in" places={r.places} value={r.place} onChange={r.setWhere} known={capture.place} />
      </Box>
      {phone && <BottomBar>{addButton}</BottomBar>}
      <Mover r={r} />
    </Shell>
  );
}
