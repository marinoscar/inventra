import { useState } from 'react';
import { Alert, Box, Button, Checkbox, Dialog, IconButton, Typography, useMediaQuery, useTheme } from '@mui/material';
import { alpha } from '@mui/material/styles';
import AddIcon from '@mui/icons-material/Add';
import ArrowBackIosNewIcon from '@mui/icons-material/ArrowBackIosNew';

import { Picture } from '../../pictures/Picture';
import type { Capture, CapturePhoto, Proposal } from './api';
import { count, isOpen, photoNumber } from './display';
import { framed } from './PhotoButton';

export interface MovePhotoDialogProps {
  capture: Capture;
  photo: CapturePhoto;
  busy: boolean;
  /** Why the server would not move it. */
  failure: string | null;
  onClose: () => void;
  onMove: (input: { proposalIds: string[]; somethingElse?: boolean }) => void;
}

const has = (proposal: Proposal, photoId: string) => proposal.photos.some((each) => each.photoId === photoId);
const row = { display: 'flex', alignItems: 'center', gap: 2, py: 1.5, minHeight: 72, borderTop: 1, borderColor: 'divider', cursor: 'pointer' } as const;
const button = { minHeight: 52, borderRadius: '14px' } as const;

/** "Move this photo" (phone-move-photo.png): which items it shows. Buttons and checkboxes only. */
export function MovePhotoDialog({ capture, photo, busy, failure, onClose, onMove }: MovePhotoDialogProps) {
  const theme = useTheme();
  const phone = useMediaQuery(theme.breakpoints.down('sm'));
  const open = capture.proposals.filter(isOpen);
  const before = open.filter((each) => has(each, photo.id)).map((each) => each.id);
  const [ticked, setTicked] = useState<string[]>(before);
  const [other, setOther] = useState(false);

  const now = capture.proposals.filter((each) => each.status !== 'rejected' && has(each, photo.id)).map((each) => each.name);
  const nothing = ticked.length === 0 && !other;
  const done = () => {
    const same = !other && ticked.length === before.length && ticked.every((id) => before.includes(id));
    if (same) return onClose();
    onMove({ proposalIds: ticked, ...(other ? { somethingElse: true } : {}) });
  };

  return (
    <Dialog open fullScreen={phone} fullWidth maxWidth="sm" onClose={onClose} aria-labelledby="move-photo" slotProps={{ paper: { sx: { bgcolor: 'background.default', backgroundImage: 'none' } } }}>
      <Box sx={{ display: 'flex', flexDirection: 'column', minHeight: '100%', px: { xs: 2, sm: 3 }, pt: 1.5 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mb: 2 }}>
          <IconButton aria-label="Back" onClick={onClose} sx={{ width: 44, height: 44, ml: -1 }}>
            <ArrowBackIosNewIcon fontSize="small" />
          </IconButton>
          <Typography id="move-photo" variant="h5" component="h2" sx={{ fontWeight: 800 }}>
            Move this photo
          </Typography>
        </Box>
        <Picture picture={photo.picture} alt={`Photo ${photoNumber(capture, photo.id)}`} use="whole" sx={{ width: '100%', height: 'auto', aspectRatio: '16 / 9', borderRadius: '16px', flexShrink: 0 }} />
        <Typography color="text.secondary" sx={{ mt: 1.5, mb: 2, overflowWrap: 'anywhere' }}>
          {now.length ? `Now with: ${now.join(', ')}` : 'Now with no item'}
        </Typography>
        {failure && (
          <Alert severity="error" sx={{ mb: 2 }}>
            {failure}
          </Alert>
        )}
        <Box component="fieldset" sx={{ border: 0, m: 0, p: 0, minWidth: 0 }}>
          <Typography component="legend" sx={{ p: 0, mb: 1, fontWeight: 700, fontSize: '1.05rem' }}>
            It shows
          </Typography>
          {open.map((proposal) => (
            <Box component="label" key={proposal.id} sx={row}>
              <Box component="span" aria-hidden sx={{ display: 'block' }}>
                <Picture picture={framed(capture.photos.find((each) => each.id === proposal.photoId), proposal.box)} alt="" use="list" categoryId={proposal.categoryId} retry={false} sx={{ width: 48 }} />
              </Box>
              <Box component="span" sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
                <Typography component="span" sx={{ display: 'block', fontWeight: 700 }}>
                  {proposal.name}
                </Typography>
                <Typography component="span" variant="body2" color="text.secondary" sx={{ display: 'block' }}>
                  {count(proposal.photos.length, 'photo', 'photos')}
                </Typography>
              </Box>
              <Checkbox
                checked={ticked.includes(proposal.id)}
                onChange={(event) => setTicked((all) => (event.target.checked ? [...all, proposal.id] : all.filter((each) => each !== proposal.id)))}
                slotProps={{ input: { 'aria-label': proposal.name } }}
                sx={{ width: 44, height: 44 }}
              />
            </Box>
          ))}
          <Box component="label" sx={row}>
            <Box aria-hidden sx={{ width: 48, height: 48, flexShrink: 0, borderRadius: '12px', display: 'grid', placeItems: 'center', color: 'primary.main', bgcolor: alpha(theme.palette.primary.main, 0.18) }}>
              <AddIcon />
            </Box>
            <Box component="span" sx={{ flex: 1, minWidth: 0 }}>
              <Typography component="span" sx={{ display: 'block', fontWeight: 700 }}>
                Something else
              </Typography>
              <Typography component="span" variant="body2" color="text.secondary" sx={{ display: 'block' }}>
                Make it its own item
              </Typography>
            </Box>
            <Checkbox checked={other} onChange={(event) => setOther(event.target.checked)} slotProps={{ input: { 'aria-label': 'Something else' } }} sx={{ width: 44, height: 44 }} />
          </Box>
        </Box>
        <Typography color="text.secondary" sx={{ mt: 2 }}>
          Both items are read again with the right photos. What you typed is kept.
        </Typography>
        <Box sx={{ flex: 1 }} />
        <Box sx={{ position: 'sticky', bottom: 0, bgcolor: 'background.default', py: 2, pb: 'calc(16px + env(safe-area-inset-bottom, 0px))' }}>
          {nothing && (
            <Typography variant="body2" color="warning.main" sx={{ mb: 1 }}>
              Tick what it shows, or remove the photo.
            </Typography>
          )}
          <Box sx={{ display: 'flex', gap: 1.5 }}>
            <Button variant="outlined" color="inherit" disabled={busy} onClick={() => onMove({ proposalIds: [] })} sx={{ ...button, flex: 1 }}>
              Remove photo
            </Button>
            <Button variant="contained" disabled={busy || nothing} onClick={done} sx={{ ...button, flex: 1.5 }}>
              Done
            </Button>
          </Box>
        </Box>
      </Box>
    </Dialog>
  );
}
