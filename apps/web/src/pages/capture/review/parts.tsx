// The pieces every review screen is made of.
import { ProposalWeb } from './ProposalWeb';
import { Box, Button, Paper, Stack, Typography, type ButtonProps } from '@mui/material';
import CheckIcon from '@mui/icons-material/Check';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import PhotoCameraOutlinedIcon from '@mui/icons-material/PhotoCameraOutlined';
import { Link as RouterLink } from 'react-router-dom';

import type { Proposal } from '../api';
import { count, isArchived, isDoubtful, unassigned } from '../display';
import { MovePhotoDialog } from '../MovePhotoDialog';
import { PhotoButton } from '../PhotoButton';
import { ProposalEditor } from '../ProposalEditor';
import { QuestionCard } from '../QuestionCard';
import { action, card } from './Shell';
import type { ReviewState } from './useReview';

export function Retake() {
  return (
    <Button variant="outlined" color="inherit" component={RouterLink} to="/capture" startIcon={<PhotoCameraOutlinedIcon />} sx={action}>
      Retake
    </Button>
  );
}

export function AddByHand({ r }: { r: ReviewState }) {
  if (!r.canAdd) return null;
  return (
    <Button variant="outlined" color="inherit" component={RouterLink} to="/inventory/new" sx={action}>
      Add by hand
    </Button>
  );
}

/** The main button: it always says how many it will add. */
export function AddButton({ r, ids, label, icon = true, disabled = false, sx }: { r: ReviewState; ids: string[]; label: string; icon?: boolean; disabled?: boolean; sx?: ButtonProps['sx'] }) {
  if (!r.canAdd) return null;
  return (
    <Button
      variant="contained"
      startIcon={icon ? <CheckIcon /> : undefined}
      disabled={disabled || r.busy || ids.length === 0 || r.place.unresolved}
      onClick={() => void r.add(ids)}
      sx={[action, ...(Array.isArray(sx) ? sx : [sx])]}
    >
      {label}
    </Button>
  );
}

export function EditButton({ r, proposal }: { r: ReviewState; proposal: Proposal }) {
  return (
    <Button variant="outlined" color="inherit" startIcon={<EditOutlinedIcon />} aria-label={`Edit ${proposal.name}`} onClick={() => r.edit(proposal)} sx={action}>
      Edit
    </Button>
  );
}

export function RejectButton({ r, proposal }: { r: ReviewState; proposal: Proposal }) {
  return (
    <Button color="inherit" disabled={r.busy} aria-label={`Do not add ${proposal.name}`} onClick={() => void r.reject(proposal)} sx={action}>
      Do not add
    </Button>
  );
}

/** Every value of one proposal, with Save, Cancel and Do not add. */
export function Fields({ r, proposal }: { r: ReviewState; proposal: Proposal }) {
  return (
    <>
      <ProposalEditor proposal={proposal} draft={r.draftFor(proposal)} onChange={(draft) => r.change(proposal, draft)} places={r.places} errors={r.fieldErrors} insideOf={r.place.placeId} />
      <ProposalWeb r={r} proposal={proposal} />
      <Savers r={r} proposal={proposal} />
    </>
  );
}

export function Savers({ r, proposal }: { r: ReviewState; proposal: Proposal }) {
  return (
    <Stack direction="row" useFlexGap sx={{ gap: 1.5, flexWrap: 'wrap', mt: 2 }}>
      <Button variant="outlined" disabled={r.busy} onClick={() => void r.save(proposal)} sx={action}>
        {r.answering(proposal) ? 'Save answer' : 'Save changes'}
      </Button>
      <Button color="inherit" onClick={() => r.forget(proposal.id)} sx={action}>
        Cancel
      </Button>
      <Button color="inherit" disabled={r.busy} onClick={() => void r.reject(proposal)} sx={action}>
        Do not add this
      </Button>
    </Stack>
  );
}

export function Question({ r, proposal, embedded, stacked, onAnswer }: { r: ReviewState; proposal: Proposal; embedded?: boolean; stacked?: boolean; onAnswer?: (optionId: string) => void }) {
  if (!proposal.question) return null;
  return (
    <QuestionCard
      embedded={embedded}
      stacked={stacked}
      proposal={proposal}
      busy={r.busy}
      onAnswer={onAnswer ?? ((optionId) => void r.answer(proposal, optionId))}
      onOther={() => r.edit(proposal, true)}
      label={r.labelOf(proposal)}
      onPhoto={r.canAdd ? (file) => r.sendLabel(proposal, file) : undefined}
    />
  );
}

/** A match to look at: say so, one tap from a new item. */
export function Doubt({ r, proposal }: { r: ReviewState; proposal: Proposal }) {
  if (!isDoubtful(proposal)) return null;
  return (
    <Stack direction="row" useFlexGap sx={{ gap: 1.5, flexWrap: 'wrap' }}>
      <Button variant="outlined" color="inherit" disabled={r.busy} aria-label={`It is different: ${proposal.name}`} onClick={() => void r.different(proposal)} sx={action}>
        It is different
      </Button>
      {isArchived(proposal) && (
        <Button color="inherit" component={RouterLink} to={`/inventory/products/${proposal.product!.id}`} sx={action}>
          Open {proposal.product!.name}
        </Button>
      )}
    </Stack>
  );
}

/** The photos no item holds, each one a tap from saying what it shows. */
export function LoosePhotos({ r }: { r: ReviewState }) {
  const loose = unassigned(r.capture);
  if (loose.length === 0) return null;
  return (
    <Paper component="section" variant="outlined" aria-labelledby="loose-photos" sx={{ ...card, my: 2 }}>
      <Typography id="loose-photos" component="h2" sx={{ fontWeight: 700 }}>
        {count(loose.length, 'photo', 'photos')} with no item
      </Typography>
      <Typography color="text.secondary" sx={{ mb: 1 }}>
        {loose.length === 1 ? 'Tap it to say what it shows. It is not added otherwise.' : 'Tap one to say what it shows. They are not added otherwise.'}
      </Typography>
      <Box role="group" aria-label="Photos with no item" sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
        {loose.map((each) => (
          <PhotoButton key={each.id} photo={each} box={null} label={`Photo ${each.position}, with no item. Move this photo`} onClick={() => r.setMoving(each.id)} />
        ))}
      </Box>
    </Paper>
  );
}

export function Mover({ r }: { r: ReviewState }) {
  const photo = r.capture.photos.find((each) => each.id === r.moving);
  if (!photo) return null;
  return (
    <MovePhotoDialog
      key={photo.id}
      capture={r.capture}
      photo={photo}
      busy={r.busy}
      failure={r.failure}
      onClose={() => r.setMoving(null)}
      onMove={(input) => void r.move(photo.id, input)}
    />
  );
}
