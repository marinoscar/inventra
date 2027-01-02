// Many things at once (phone-review-many.png, review-many.png): filter, tick,
// change together, add. Ready ones start ticked; one with a question never is.
// With a place to go in (phone-place-review.png), what is already there is set
// apart and never part of "Add N".
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, ButtonBase, Checkbox, Paper, Stack, Typography, useMediaQuery, useTheme } from '@mui/material';
import { alpha } from '@mui/material/styles';

import { Picture } from '../../../pictures/Picture';
import type { Proposal } from '../api';
import { count, dayLabel, hereEntries, needsYou, placeOf } from '../display';
import { AddedList } from './AddedList';
import { AlreadyHere } from './AlreadyHere';
import { BulkActions } from './BulkActions';
import { ItemDetail } from './ItemDetail';
import { columns, ManyRow } from './ManyRow';
import { BatchNotices, Notices } from './Notices';
import { AddButton, LoosePhotos, Mover } from './parts';
import { ReviewPlace } from './ReviewPlace';
import { action, big, BottomBar, card, PageHeader, Shell, useIsPhone } from './Shell';
import { placeSummary } from './summary';
import type { ReviewState } from './useReview';

type Filter = 'all' | 'ready' | 'questions' | 'here';

/** Rows drawn before "N more". A phone keeps the actions below within reach. */
const FIRST = { phone: 5, wide: 50 };
/** A few more than fit is not worth hiding. */
const SLACK = 3;

export function ManyItems({ r, onOneByOne }: { r: ReviewState; onOneByOne: () => void }) {
  const { capture } = r;
  const phone = useIsPhone();
  const theme = useTheme();
  /** The list and the opened item side by side. */
  const wide = useMediaQuery(theme.breakpoints.up('md'));
  const [chosen, setFilter] = useState<Filter>('all');
  // The last of those already here was decided: their filter goes with them.
  const filter = chosen === 'here' && r.here.length === 0 ? 'all' : chosen;
  const [all, setAll] = useState(false);

  const questions = r.open.filter(needsYou);
  const listed = filter === 'ready' ? r.addable : filter === 'questions' ? questions : filter === 'here' ? [] : r.open;
  /** Where they all go, named; without it the screen speaks of no place. */
  const target = placeSummary(r).name;
  const first = phone ? FIRST.phone : FIRST.wide;
  // What the server refused is never folded away.
  const everything = all || listed.length <= first + SLACK || listed.some((each) => r.marked[each.id]);
  const rows = everything ? listed : listed.slice(0, first);

  const ids = r.ticked;
  const allTicked = ids.length === r.addable.length && ids.length > 0;

  const current = wide ? (listed.find((each) => each.id === r.selected) ?? listed[0]) : listed.find((each) => each.id === r.selected);

  // What is here when the list is shown is the person's to untick; what comes later, theirs to take.
  const { look } = r;
  useEffect(() => look(), [look]);

  // The rows are memoised, so what they call must not change with every render.
  const latest = useRef(r);
  latest.current = r;
  const openRow = useCallback((id: string) => {
    const { selected, setSelected } = latest.current;
    setSelected(!wide && selected === id ? null : id);
  }, [wide]);

  // A refusal names a row that a filter may hide.
  const refused = Object.keys(r.marked).length > 0;
  useEffect(() => {
    if (refused) setFilter('all');
  }, [refused]);

  const things = count(r.open.length + r.here.length, 'thing', 'things');
  const photos = count(capture.photos.length, 'photo', 'photos');
  const cover = capture.photos[0];
  const where = capture.place?.path.join(', ') ?? 'No place yet';
  const title = target ? `${things} for ${target}` : null;
  /** Nothing left to add: only what is already here is asked about. */
  const onlyHere = r.open.length === 0;
  const alreadyHere = (filter === 'all' || filter === 'here') && <AlreadyHere r={r} place={target ?? 'this place'} />;
  const addButton = (label: string, sx?: object) =>
    r.open.length > 0 && <AddButton r={r} ids={ids} label={target ? `Add ${ids.length} to ${target}` : label} sx={sx} />;
  const oneByOne = (sx?: object) => (
    <Button variant="outlined" color="inherit" onClick={onOneByOne} sx={{ ...action, ...sx }}>
      One by one
    </Button>
  );

  // With a place, pressing the chosen filter again shows everything.
  const pill = (value: Filter, label: string, tone: 'text' | 'primary' | 'warning') => (
    <FilterPill label={label} tone={tone} selected={filter === value} onClick={() => setFilter(target && filter === value ? 'all' : value)} />
  );
  const filters = (
    <Box role="group" aria-label="Filter" sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5 }}>
      {!target && pill('all', `All ${r.open.length}`, 'text')}
      {pill('ready', `${target ? 'New' : 'Ready'} ${r.addable.length}`, 'primary')}
      {pill('questions', `Questions ${questions.length}`, 'warning')}
      {r.here.length > 0 && pill('here', `Already here ${hereEntries(r.here).length}`, 'text')}
    </Box>
  );

  const toggleAll = () => (allTicked ? r.tickNone() : r.tickAll());
  const selectionBox = (label: string) => (
    <Checkbox
      checked={allTicked}
      indeterminate={!allTicked && ids.length > 0}
      disabled={r.addable.length === 0}
      onChange={toggleAll}
      slotProps={{ input: { 'aria-label': label } }}
      sx={{ width: 44, height: 44 }}
    />
  );

  const heading = phone ? (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
      {selectionBox(`Tick all ${r.addable.length} that are ready`)}
      <Typography role="status" sx={{ flex: 1, fontWeight: 700 }}>
        {target && allTicked ? (ids.length === 1 ? 'The new thing is selected' : `All ${ids.length} new things selected`) : `${ids.length} of ${r.addable.length} selected`}
      </Typography>
      {!target && (
        <Button disabled={r.addable.length === 0} onClick={r.tickAll} sx={action}>
          Select all
        </Button>
      )}
    </Box>
  ) : (
    <Box sx={{ ...columns, color: 'text.secondary', py: 0.5 }}>
      {selectionBox(`Select all ${r.addable.length} that are ready`)}
      <Typography variant="body2">Select all {r.addable.length} that are ready</Typography>
      <Typography variant="body2" sx={{ display: { xs: 'none', md: 'block' } }}>
        Place
      </Typography>
      <Typography variant="body2" sx={{ display: { xs: 'none', md: 'block' }, textAlign: 'right', pr: 1 }}>
        How many
      </Typography>
    </Box>
  );

  const list = (
    <>
      {heading}
      <Box component="ul" aria-label="What I found" sx={{ m: 0, p: 0 }}>
        {rows.map((proposal: Proposal) => {
          const blocked = !r.addable.includes(proposal);
          return (
            <ManyRow
              key={proposal.id}
              proposal={proposal}
              photo={capture.photos.find((each) => each.id === proposal.photoId)}
              place={wide ? (placeOf(proposal, capture)?.path.at(-1) ?? 'No place yet') : undefined}
              own={!wide && proposal.placeId && proposal.placeId !== r.place.placeId ? proposal.place?.path.join(', ') : undefined}
              checked={ids.includes(proposal.id)}
              blocked={blocked}
              current={current?.id === proposal.id}
              error={r.marked[proposal.id]}
              unsaved={r.dirty(proposal) && !(r.openId === proposal.id && current?.id === proposal.id)}
              onCheck={r.tick}
              onOpen={openRow}
            >
              {!wide && current?.id === proposal.id ? <ItemDetail r={r} proposal={proposal} /> : undefined}
            </ManyRow>
          );
        })}
      </Box>
      {listed.length === 0 && filter !== 'here' && (
        <Typography color="text.secondary" sx={{ py: 3, textAlign: 'center', borderTop: 1, borderColor: 'divider' }}>
          {filter === 'questions' ? 'No questions.' : 'Nothing is ready yet.'}
        </Typography>
      )}
      {rows.length < listed.length && (
        <Box sx={{ borderTop: 1, borderColor: 'divider', textAlign: 'center', py: 0.5 }}>
          <Button color="inherit" onClick={() => setAll(true)} sx={{ ...action, color: 'text.secondary' }}>
            {listed.length - rows.length} more
          </Button>
        </Box>
      )}
    </>
  );

  return (
    <Shell>
      {phone ? (
        <>
          <PageHeader title={title ?? things} />
          {!target && (
          <Box sx={{ display: 'flex', gap: 2, alignItems: 'center', mb: 2 }}>
            <Box aria-hidden>
              <Picture picture={cover?.picture} alt="" use="list" retry={false} />
            </Box>
            <Box sx={{ minWidth: 0 }}>
              <Typography sx={{ fontWeight: 700 }}>{photos}</Typography>
              <Typography variant="body2" color="text.secondary">
                {dayLabel(capture.createdAt)}. {where}
              </Typography>
            </Box>
          </Box>
          )}
        </>
      ) : (
        <PageHeader
          title={title ?? `${things} from ${photos}`}
          subtitle={`${dayLabel(capture.createdAt)}. ${target ? photos : where}. Nothing is in your inventory until you add it.`}
          actions={
            <>
              {oneByOne()}
              {addButton(`Add ${ids.length} selected`)}
            </>
          }
        />
      )}
      <ReviewPlace r={r} />
      <Notices r={r} />
      <BatchNotices r={r} />
      <AddedList r={r} />
      {r.fresh > 0 && (
        <Box sx={{ mb: 2 }} role="status">
          <Button variant="outlined" color="inherit" onClick={r.takeNew} sx={{ ...action, borderColor: 'divider' }}>
            {r.fresh} new, select them
          </Button>
        </Box>
      )}
      {!r.canAdd && (
        <Alert severity="info" sx={{ mb: 2 }}>
          You can check what was found, but not add it.
        </Alert>
      )}
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5, justifyContent: 'space-between', alignItems: 'center', mb: phone ? 1 : 2.5 }}>
        {filters}
        {!phone && !onlyHere && (
          <Stack direction="row" useFlexGap sx={{ gap: 1.5, flexWrap: 'wrap', alignItems: 'center' }}>
            <Typography role="status" variant="body2" color="text.secondary">
              {ids.length} selected
            </Typography>
            <BulkActions r={r} ids={ids} />
          </Stack>
        )}
      </Box>
      {onlyHere ? (
        <AlreadyHere r={r} place={target ?? 'this place'} />
      ) : phone ? (
        <>
          {filter !== 'here' && list}
          {alreadyHere}
        </>
      ) : (
        <Box sx={{ display: 'grid', gap: 3, alignItems: 'start', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 7fr) minmax(0, 3fr)' } }}>
          <Paper variant="outlined" sx={{ ...card, minWidth: 0 }}>
            {filter !== 'here' && list}
            {alreadyHere}
          </Paper>
          {wide && current && (
            <Paper
              component="section"
              variant="outlined"
              aria-labelledby="item-detail"
              sx={{ ...card, minWidth: 0, position: 'sticky', top: 80, maxHeight: 'calc(100vh - 96px)', overflowY: 'auto' }}
            >
              <Typography id="item-detail" variant="h6" component="h2" sx={{ mb: 2, overflowWrap: 'anywhere' }}>
                {current.name}
              </Typography>
              <ItemDetail r={r} proposal={current} />
            </Paper>
          )}
        </Box>
      )}
      {phone && (
        <>
          {!onlyHere && (
          <Box component="section" aria-labelledby="bulk" sx={{ bgcolor: 'action.hover', borderRadius: 3, p: 2, mt: 2 }}>
            <Typography id="bulk" component="h2" sx={{ fontWeight: 700, mb: 1.5 }}>
              For the {ids.length} selected
            </Typography>
            <Stack direction="row" useFlexGap sx={{ gap: 1.5, flexWrap: 'wrap' }}>
              <BulkActions r={r} ids={ids} />
            </Stack>
          </Box>
          )}
          <LoosePhotos r={r} />
          <BottomBar>
            {oneByOne({ ...big, px: 3, flexShrink: 0 })}
            {addButton(`Add ${ids.length}`, { ...big, flex: 1 })}
          </BottomBar>
        </>
      )}
      {!phone && <LoosePhotos r={r} />}
      <Mover r={r} />
    </Shell>
  );
}

/** A filter shaped as the mocks draw it; the words carry the meaning, the colour helps. */
function FilterPill({ label, tone, selected, onClick }: { label: string; tone: 'text' | 'primary' | 'warning'; selected: boolean; onClick: () => void }) {
  return (
    <ButtonBase focusRipple aria-pressed={selected} onClick={onClick} sx={{ minHeight: 44, borderRadius: 6, '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main' } }}>
      <Box
        component="span"
        sx={(theme) => {
          const color = tone === 'text' ? theme.palette.text.primary : theme.palette[tone].main;
          const yellowOnLight = tone === 'primary' && theme.palette.mode === 'light';
          return {
            px: 2,
            py: 0.75,
            borderRadius: 6,
            typography: 'body2',
            fontWeight: 700,
            color: yellowOnLight ? theme.palette.text.primary : color,
            bgcolor: alpha(color, 0.16),
            border: '2px solid',
            borderColor: selected ? color : 'transparent',
          };
        }}
      >
        {label}
      </Box>
    </ButtonBase>
  );
}
