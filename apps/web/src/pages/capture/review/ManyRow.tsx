// One line of the many-items list: tick, picture, name, place and how many.
import { memo, type ReactNode } from 'react';
import { Box, ButtonBase, Checkbox, Typography } from '@mui/material';

import { Picture } from '../../../pictures/Picture';
import type { CapturePhoto, Proposal } from '../api';
import { Tag } from '../Chip';
import { cardLine, isDoubtful, isReading, lineOf, needsYou } from '../display';
import { hidden } from '../hidden';
import { framed } from '../PhotoButton';

export interface ManyRowProps {
  proposal: Proposal;
  photo: CapturePhoto | undefined;
  /** Where it will go; not given on a phone. */
  place?: string;
  /** A place of its own, said under the line (phone). */
  own?: string;
  checked: boolean;
  /** It cannot be ticked: a question, an archived item or photos being read. */
  blocked: boolean;
  current: boolean;
  error?: string;
  unsaved?: boolean;
  onCheck: (id: string, checked: boolean) => void;
  onOpen: (id: string) => void;
  /** Under the row, on a phone. */
  children?: ReactNode;
}

/** The columns the list and its heading share. */
export const columns = { display: 'grid', alignItems: 'center', columnGap: 1.5, gridTemplateColumns: { xs: '44px minmax(0, 1fr)', md: '44px minmax(0, 1fr) minmax(0, 160px) 90px' } } as const;

function Row({ proposal, photo, place, own, checked, blocked, current, error, unsaved, onCheck, onOpen, children }: ManyRowProps) {
  const warn = needsYou(proposal) || isDoubtful(proposal);
  const line = isReading(proposal) ? 'Reading the photos again' : needsYou(proposal) ? lineOf(proposal) : cardLine(proposal, { category: true });
  return (
    <Box component="li" aria-label={proposal.name} sx={{ borderTop: 1, borderColor: 'divider', listStyle: 'none', bgcolor: current ? 'action.hover' : undefined, borderRadius: current ? 2 : 0 }}>
      <Box sx={columns}>
        <Checkbox
          checked={checked}
          disabled={blocked}
          onChange={(event) => onCheck(proposal.id, event.target.checked)}
          slotProps={{ input: { 'aria-label': `Add ${proposal.name}` } }}
          sx={{ width: 44, height: 44 }}
        />
        <ButtonBase
          focusRipple
          aria-expanded={current}
          onClick={() => onOpen(proposal.id)}
          sx={{ display: 'flex', gap: 1.5, py: 1.25, textAlign: 'left', minWidth: 0, borderRadius: 2, '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main' } }}
        >
          <Box component="span" aria-hidden sx={{ flexShrink: 0, display: 'block' }}>
            <Picture picture={framed(photo, proposal.box)} alt="" use="list" categoryId={proposal.categoryId} retry={false} sx={{ width: 56 }} />
          </Box>
          <Box component="span" sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
            <Typography component="span" sx={{ display: 'block', fontWeight: 700 }}>
              {proposal.name}
            </Typography>
            <Typography component="span" variant="body2" sx={{ display: 'block', color: warn ? 'warning.main' : 'text.secondary' }}>
              {line}
            </Typography>
            {own && (
              <Typography component="span" variant="body2" sx={{ display: 'block', color: 'text.secondary' }}>
                In {own}
              </Typography>
            )}
            {needsYou(proposal) && <Tag tone="warning">Needs you</Tag>}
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
          {/* A phone shows the count at the end of the row; a desktop has its own column. */}
          <Typography component="span" sx={{ display: { xs: 'block', md: 'none' }, alignSelf: 'center', fontWeight: 800, fontSize: '1.15rem', flexShrink: 0 }}>
            <Box component="span" sx={hidden}>
              , count{' '}
            </Box>
            {proposal.quantity}
          </Typography>
        </ButtonBase>
        {place !== undefined && (
          <>
            <Typography variant="body2" color="text.secondary" noWrap title={place}>
              {place}
            </Typography>
            <Typography sx={{ fontWeight: 800, textAlign: 'right', pr: 1 }}>{proposal.quantity}</Typography>
          </>
        )}
      </Box>
      {children && <Box sx={{ pb: 2, px: 0.5 }}>{children}</Box>}
    </Box>
  );
}

/** Two hundred rows: a change to one leaves the others as drawn. */
export const ManyRow = memo(Row);
