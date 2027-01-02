import type { ReactNode } from 'react';
import { Box, ButtonBase, Checkbox, Paper, Typography } from '@mui/material';

import { Picture } from '../../pictures/Picture';
import type { Capture, Proposal } from './api';
import { Tag } from './Chip';
import { cardLine, chipOf, isDoubtful, isReading, needsYou, photoNumber } from './display';
import { hidden } from './hidden';
import { framed, PhotoButton } from './PhotoButton';

export interface ItemCardProps {
  capture: Capture;
  proposal: Proposal;
  /** Will be added by "Add N ready". */
  checked: boolean;
  /** It cannot be added as it is: a question, an archived item or photos being read. */
  blocked: boolean;
  onCheck: (checked: boolean) => void;
  expanded: boolean;
  onExpand: () => void;
  onPhoto: (photoId: string) => void;
  error?: string;
  unsaved?: boolean;
  /** Under the photos: the question, the reading, the fields. */
  children?: ReactNode;
}

/** One item of several with its photos (phone-photo-groups.png). */
export function ItemCard({ capture, proposal, checked, blocked, onCheck, expanded, onExpand, onPhoto, error, unsaved, children }: ItemCardProps) {
  const heading = `item-${proposal.id}`;
  const main = capture.photos.find((each) => each.id === proposal.photoId);
  const warn = isDoubtful(proposal);
  // "Needs you" is said with the question itself.
  const chip = needsYou(proposal) ? null : chipOf(proposal);
  return (
    <Paper component="li" aria-labelledby={heading} sx={{ p: 2, borderRadius: '16px', listStyle: 'none', minWidth: 0, backgroundImage: 'none' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <Checkbox
          checked={checked}
          disabled={blocked}
          onChange={(event) => onCheck(event.target.checked)}
          slotProps={{ input: { 'aria-label': `Add ${proposal.name}` } }}
          sx={{ width: 44, height: 44, ml: -1, flexShrink: 0 }}
        />
        <ButtonBase
          focusRipple
          aria-expanded={expanded}
          onClick={onExpand}
          sx={{ flex: 1, minWidth: 0, display: 'flex', gap: 1.5, textAlign: 'left', borderRadius: 2, py: 0.5, '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main' } }}
        >
          <Box component="span" aria-hidden sx={{ flexShrink: 0, display: 'block' }}>
            <Picture picture={framed(main, proposal.box)} alt="" use="list" categoryId={proposal.categoryId} retry={false} sx={{ width: 56 }} />
          </Box>
          <Box component="span" sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
            <Typography id={heading} component="span" sx={{ display: 'block', fontWeight: 700 }}>
              {proposal.name}
            </Typography>
            <Typography component="span" variant="body2" sx={{ display: 'block', color: warn ? 'warning.main' : 'text.secondary' }}>
              {cardLine(proposal)}
            </Typography>
            {chip && chip.tone === 'warning' && <Tag tone={chip.tone}>{chip.label}</Tag>}
            {error && (
              <Typography component="span" variant="body2" sx={{ display: 'block', color: 'error.main', fontWeight: 700 }}>
                Not added: {error}
              </Typography>
            )}
            {unsaved && (
              <Typography component="span" variant="body2" sx={{ display: 'block', color: 'text.secondary', fontStyle: 'italic' }}>
                Changes not saved yet
              </Typography>
            )}
          </Box>
          <Typography component="span" sx={{ fontWeight: 800, fontSize: '1.2rem', flexShrink: 0 }}>
            <Box component="span" sx={hidden}>
              , count{' '}
            </Box>
            {proposal.quantity}
          </Typography>
        </ButtonBase>
      </Box>

      {proposal.photos.length > 0 && (
        <Box role="group" aria-label={`Photos of ${proposal.name}`} sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mt: 1.5 }}>
          {proposal.photos.map(({ photoId, box }) => {
            const photo = capture.photos.find((each) => each.id === photoId);
            if (!photo) return null;
            return <PhotoButton key={photoId} photo={photo} box={box} label={`Photo ${photoNumber(capture, photoId)} of ${proposal.name}. Move this photo`} onClick={() => onPhoto(photoId)} />;
          })}
        </Box>
      )}

      {isReading(proposal) && (
        <Typography role="status" color="text.secondary" sx={{ mt: 1.5 }}>
          Reading the photos again
        </Typography>
      )}
      {proposal.photoReading === 'failed' && (
        <Typography color="warning.main" sx={{ mt: 1.5 }}>
          The photos could not be read again. Check the details.
        </Typography>
      )}
      {children}
    </Paper>
  );
}
