// One thing found: a filled-in form instead of a list.
import { ProposalWeb } from './ProposalWeb';
import { Box, Button, ButtonBase, Stack, TextField, Typography } from '@mui/material';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';

import { Picture } from '../../../pictures/Picture';
import { attributeRows, dateLabel } from '../../inventory/itemApi';
import { AddPhotoTile } from '../AddPhotoTile';
import type { Proposal } from '../api';
import { Tag } from '../Chip';
import { count, isDoubtful, isLikely, isReading, onLabel, photoNumber } from '../display';
import { CategorySelect, PlaceOverride, ProposalEditor, QuantityInput } from '../ProposalEditor';
import { LabelStatus } from '../QuestionCard';
import { WhereField } from '../WhereField';
import { AddedList } from './AddedList';
import { BatchNotices, Notices } from './Notices';
import { AddButton, Doubt, LoosePhotos, Mover, Question, Retake, Savers } from './parts';
import { ResultPhoto } from './ResultPhoto';
import { action, big, BottomBar, PageHeader, Shell, useIsPhone } from './Shell';
import { placeSummary } from './summary';
import type { ReviewState } from './useReview';

/** The tile that adds a photo to an item goes once it has this many. */
const MAX_ITEM_PHOTOS = 10;

export function OneThing({ r, one }: { r: ReviewState; one: Proposal }) {
  const { capture } = r;
  const phone = useIsPhone();
  const several = capture.photos.length > 1;
  const { path, subtitle } = placeSummary(r);
  const addButton = (
    <AddButton
      r={r}
      ids={r.addable.map((each) => each.id)}
      label={several ? 'Add to inventory' : path ? `Save in ${path.at(-1)}` : 'Save'}
      icon={!phone || several}
      sx={phone ? { ...big, flex: 1 } : undefined}
    />
  );
  const draft = r.draftFor(one);
  const expanded = r.openId === one.id;
  const madeBy = [one.brand, one.model].filter(Boolean).join(' ');
  const rows = [
    { label: 'Brand and model', value: madeBy, edited: one.editedFields.some((field) => field === 'brand' || field === 'model'), fields: ['model', 'brand'] },
    ...attributeRows(one).map((row) => ({ label: row.label, value: row.value, edited: one.editedFields.includes(row.field), fields: [row.field.replace(/^attributes\./, 'attr:')] })),
    { label: 'Good for', value: one.usedFor ?? '', edited: one.editedFields.includes('usedFor'), fields: [] },
    ...one.extraDetails.map((row) => ({ label: row.label, value: row.value, edited: one.editedFields.includes('extraDetails'), fields: [`extra:${row.label}`] })),
    ...(several && one.expiresOn ? [{ label: 'Best by', value: dateLabel(one.expiresOn), edited: one.editedFields.includes('expiresOn'), fields: ['expiresOn'] }] : []),
  ].filter((row) => row.value);
  const read = (value: string) => onLabel(value, one.labelText);
  /** The photo a value was read from, unless the person has since changed it. */
  const from = (...fields: string[]) => {
    const source = one.sources.find((each) => fields.includes(each.field));
    const number = source && photoNumber(capture, source.photoId);
    return number ? `Photo ${number}` : null;
  };
  const mine = one.photos.flatMap(({ photoId, box }) => {
    const found = capture.photos.find((each) => each.id === photoId);
    return found ? [{ photo: found, box }] : [];
  });
  const shownPhoto = (mine.find((each) => each.photo.id === r.photoId) ?? mine[0])?.photo;
  // Several photos, or "One thing": its photos in a row, with a tile to add one.
  const gallery = several || capture.subject === 'one';
  const adding = r.labelOf(one).state === 'sending' || r.labelOf(one).state === 'reading';
  const photos = gallery && (
    <Box>
      {shownPhoto && <Picture picture={shownPhoto.picture} alt={`Photo ${photoNumber(capture, shownPhoto.id)}`} use="card" sx={{ borderRadius: '16px' }} />}
      {mine.length > 0 && (
        <Box role="group" aria-label="Photos" sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mt: 1 }}>
          {mine.map(({ photo: each }) => (
            // A tap shows it large; "Move this photo" below is for the one shown.
            <ButtonBase
              key={each.id}
              focusRipple
              aria-label={`Photo ${photoNumber(capture, each.id)}`}
              aria-pressed={each.id === shownPhoto?.id}
              onClick={() => r.setPhotoId(each.id)}
              onContextMenu={(event) => {
                event.preventDefault();
                r.setMoving(each.id);
              }}
              sx={{ borderRadius: '14px', p: '2px', border: 2, borderColor: each.id === shownPhoto?.id ? 'primary.main' : 'transparent', '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main' } }}
            >
              <Box component="span" aria-hidden sx={{ display: 'block' }}>
                <Picture picture={each.picture} alt="" use="list" retry={false} sx={{ width: 56 }} />
              </Box>
            </ButtonBase>
          ))}
          {r.canAdd && mine.length < MAX_ITEM_PHOTOS && <AddPhotoTile disabled={r.busy || adding} onFile={(file) => r.sendLabel(one, file)} />}
        </Box>
      )}
      <Typography color="text.secondary" sx={{ mt: 1 }}>
        {count(mine.length, 'photo', 'photos')}, 1 item.{mine.length > 1 ? ' All stay with it.' : ''}
      </Typography>
      {shownPhoto && several && (
        <Button variant="text" color="inherit" onClick={() => r.setMoving(shownPhoto.id)} sx={{ ...action, textDecoration: 'underline', px: 0 }}>
          Move this photo
        </Button>
      )}
      {isReading(one) && (
        <Typography role="status" color="text.secondary">
          Reading the photos again
        </Typography>
      )}
      {one.photoReading === 'failed' && <Typography color="warning.main">The photos could not be read again. Check the details.</Typography>}
    </Box>
  );
  const where = (
    <>
      <WhereField label="Where does it go?" places={r.places} value={r.place} onChange={r.setWhere} known={capture.place} />
      {one.placeId && <Typography color="text.secondary">Goes in {one.place?.path.join(', ')} instead. Change it under Edit.</Typography>}
    </>
  );

  return (
    <Shell>
      <PageHeader
        title={one.name}
        subtitle={phone ? undefined : subtitle}
        actions={
          !phone && (
            <>
              <Retake />
              <Button
              variant="outlined"
              color="inherit"
              startIcon={<EditOutlinedIcon />}
              aria-expanded={expanded}
              onClick={() => (expanded ? r.setOpenId(null) : r.edit(one))}
              sx={action}
            >
              Edit
            </Button>
            {addButton}
            </>
          )
        }
      />
      <Notices r={r} />
      <BatchNotices r={r} />
      <AddedList r={r} />
      <Box sx={{ display: 'grid', gap: 3, alignItems: 'start', gridTemplateColumns: { xs: '1fr', md: 'minmax(0, 1fr) minmax(0, 1fr)' } }}>
        <Stack spacing={2} sx={{ minWidth: 0 }}>
          {photos || <ResultPhoto r={r} />}
          <Question r={r} proposal={one} />
          {!one.question && <LabelStatus label={r.labelOf(one)} asked={false} />}
        </Stack>
        <Stack spacing={2} sx={{ minWidth: 0 }}>
          {one.productId === null && (
            <TextField
              label="Name"
              value={draft.name}
              onChange={(event) => r.change(one, { ...draft, name: event.target.value })}
              error={Boolean(r.fieldErrors.name)}
              helperText={r.fieldErrors.name ?? (!one.editedFields.includes('name') && from('name') ? `Read from ${from('name')!.toLowerCase()}` : undefined)}
              fullWidth
              slotProps={{ htmlInput: { maxLength: 200 } }}
            />
          )}
          {!several && where}
          <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: one.productId ? '1fr' : '1fr 1fr' }}>
            {one.productId === null && <CategorySelect draft={draft} onChange={(next) => r.change(one, next)} errors={r.fieldErrors} />}
            <QuantityInput draft={draft} onChange={(next) => r.change(one, next)} errors={r.fieldErrors} />
          </Box>
          {one.product && (
            <Box>
              <Tag tone={isDoubtful(one) ? 'warning' : 'primary'}>{one.product.archived ? 'Archived item' : isLikely(one) ? 'Check' : 'Known item'}</Tag>
              <Typography color="text.secondary" sx={{ mt: 1, mb: isDoubtful(one) ? 1.5 : 0 }}>
                {one.product.archived
                  ? `${one.product.name} is archived. Restore it, or say it is different.`
                  : `Adds to ${one.product.name}. You have ${one.product.held}.${one.match?.reason ? ` ${one.match.reason}.` : ''}`}
              </Typography>
              <Doubt r={r} proposal={one} />
            </Box>
          )}
          {expanded ? (
            <Box>
              <ProposalEditor proposal={one} draft={draft} onChange={(next) => r.change(one, next)} places={r.places} errors={r.fieldErrors} without="basics" insideOf={r.place.placeId} />
              <Box sx={{ mt: 2 }}>
                <PlaceOverride one={one} draft={draft} places={r.places} onChange={(next) => r.change(one, next)} insideOf={r.place.placeId} />
              </Box>
              <Savers r={r} proposal={one} />
            </Box>
          ) : (
            <Box component="dl" sx={{ m: 0 }}>
              {rows.map((row) => (
                <Box key={row.label} sx={{ display: 'flex', justifyContent: 'space-between', gap: 2, py: 1.5, borderTop: 1, borderColor: 'divider' }}>
                  <Typography component="dt" color="text.secondary">
                    {row.label}
                  </Typography>
                  <Box component="dd" sx={{ m: 0, display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', alignItems: 'center', gap: 1, textAlign: 'right' }}>
                    <Typography sx={{ fontWeight: 700, overflowWrap: 'anywhere' }}>{row.value}</Typography>
                    {!row.edited && (from(...row.fields) ? <Tag tone="primary">{from(...row.fields)!}</Tag> : read(row.value) ? <Tag tone="primary">Label read</Tag> : <Tag tone="neutral">Suggested</Tag>)}
                  </Box>
                </Box>
              ))}
            </Box>
          )}
          <ProposalWeb r={r} proposal={one} />
          {several && where}
        </Stack>
      </Box>
      <LoosePhotos r={r} />
      {phone && (
        <BottomBar>
          <Button
            variant="outlined"
            color="inherit"
            startIcon={<EditOutlinedIcon />}
            aria-expanded={Boolean(r.openId)}
            onClick={() => (r.openId ? r.setOpenId(null) : r.edit(one))}
            sx={{ ...big, px: 3 }}
          >
            Edit
          </Button>
          {addButton}
        </BottomBar>
      )}
      <Mover r={r} />
    </Shell>
  );
}
