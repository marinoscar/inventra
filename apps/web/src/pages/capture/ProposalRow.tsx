import type { ReactNode } from 'react';
import { Box, ButtonBase, Typography } from '@mui/material';
import { hidden } from './hidden';

import { CONTEXT, type Rect } from '../../pictures/framing';
import { Picture } from '../../pictures/Picture';
import type { CapturePhoto, Proposal } from './api';
import { Tag } from './Chip';
import { chipOf, countLabel, isDoubtful, lineOf, needsYou } from './display';

export interface ProposalRowProps {
  proposal: Proposal;
  photo: CapturePhoto | undefined;
  selected: boolean;
  /** A phone: no number circle and no chip, and the line says to tap. */
  compact: boolean;
  onSelect: () => void;
  /** Shown under the row whether or not it is chosen. */
  actions?: ReactNode;
  /** Why the server refused it. */
  error?: string;
  /** Something typed here is not saved yet. */
  unsaved?: boolean;
  /** Shown under the row once chosen: its actions, question or fields. */
  children?: ReactNode;
}

/** A focus is shown with room around it; for a thumbnail the box itself should fill the square. */
const tight = ({ x, y, w, h }: Rect): Rect => {
  const by = CONTEXT * 1.15;
  return { x: x + (w * (1 - by)) / 2, y: y + (h * (1 - by)) / 2, w: w * by, h: h * by };
};

/** One thing found: picture, name, what it matched, count and what the person should know. */
export function ProposalRow({ proposal, photo, selected, compact, onSelect, actions, error, unsaved, children }: ProposalRowProps) {
  const chip = chipOf(proposal);
  const warn = needsYou(proposal) || isDoubtful(proposal);
  // The thumbnail is the photo, framed on this thing.
  const picture = photo?.picture && proposal.box ? { ...photo.picture, focus: tight(proposal.box) } : photo?.picture;

  return (
    <Box component="li" sx={{ borderTop: 1, borderColor: 'divider' }}>
      <ButtonBase
        focusRipple
        aria-expanded={selected}
        onClick={onSelect}
        sx={{
          width: '100%',
          display: 'flex',
          gap: 1.5,
          py: 1.75,
          px: 0.5,
          textAlign: 'left',
          borderRadius: 2,
          ...(selected && { bgcolor: 'action.selected' }),
          '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main' },
        }}
      >
        {compact ? (
          <Box component="span" sx={hidden}>
            {proposal.position},{' '}
          </Box>
        ) : (
          <Box
            component="span"
            sx={{
              flexShrink: 0,
              width: 32,
              height: 32,
              borderRadius: '50%',
              display: 'grid',
              placeItems: 'center',
              bgcolor: warn ? 'warning.main' : '#ffd02e',
              color: warn ? 'warning.contrastText' : '#211a00',
              fontWeight: 800,
            }}
          >
            {proposal.position}
          </Box>
        )}
        <Box component="span" aria-hidden sx={{ flexShrink: 0, display: 'block' }}>
          <Picture picture={picture} alt="" use="list" categoryId={proposal.categoryId} retry={false} sx={compact ? undefined : { width: 56 }} />
        </Box>
        <Box component="span" sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
          <Typography component="span" sx={{ display: 'block', fontWeight: 700 }}>
            {proposal.name}
          </Typography>
          <Typography component="span" variant="body2" sx={{ display: 'block', color: warn ? 'warning.main' : 'text.secondary' }}>
            {compact && needsYou(proposal) && !proposal.labelReading ? `Tap to answer: ${lineOf(proposal)}` : lineOf(proposal)}
          </Typography>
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
        <Typography component="span" sx={{ fontWeight: 800, fontSize: '1.4rem', flexShrink: 0 }}>
          <Box component="span" sx={hidden}>
            , count{' '}
          </Box>
          {countLabel(proposal)}
        </Typography>
        {chip && (
          <Box component="span" sx={compact ? hidden : { flexShrink: 0, minWidth: 92, textAlign: 'right' }}>
            <Tag tone={chip.tone}>{chip.label}</Tag>
          </Box>
        )}
      </ButtonBase>
      {actions && <Box sx={{ px: 0.5, pb: 1.5 }}>{actions}</Box>}
      {selected && children && <Box sx={{ pb: 2, px: 0.5 }}>{children}</Box>}
    </Box>
  );
}
