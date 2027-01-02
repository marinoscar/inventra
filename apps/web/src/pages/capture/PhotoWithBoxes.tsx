import { useState } from 'react';
import { Box, ButtonBase } from '@mui/material';

import { Picture } from '../../pictures/Picture';
import type { CapturePhoto, Proposal } from './api';
import { needsYou } from './display';

export interface PhotoWithBoxesProps {
  photo: CapturePhoto;
  /** Those seen on this photo. */
  proposals: Array<Pick<Proposal, 'id' | 'position' | 'name' | 'box' | 'status'>>;
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** Read out for the photo itself. */
  alt: string;
}

const percent = (n: number) => `${n * 100}%`;

/**
 * The photo with a numbered box on each thing. A box is a button named like its
 * row ("3, AA batteries"); the list says everything without the picture.
 */
export function PhotoWithBoxes({ photo, proposals, selectedId, onSelect, alt }: PhotoWithBoxesProps) {
  const [measured, setMeasured] = useState<{ width: number; height: number } | null>(null);
  const { picture } = photo;
  const size = picture?.width && picture.height ? { width: picture.width, height: picture.height } : measured;
  const ratio = size ? size.width / size.height : 4 / 3;

  return (
    // As wide as there is room, never taller than most of the screen; the boxes sit on the picture itself.
    <Box sx={{ position: 'relative', width: `min(100%, ${Math.round(ratio * 62)}vh)`, mx: 'auto', aspectRatio: String(ratio) }}>
      <Picture picture={picture} alt={alt} use="whole" onSize={setMeasured} sx={{ position: 'absolute', inset: 0, borderRadius: 3 }} />
      {proposals.map((proposal) => {
        const box = proposal.box;
        if (!box) return null;
        const selected = proposal.id === selectedId;
        const color = needsYou(proposal) ? 'warning.main' : '#ffd02e';
        return (
          <ButtonBase
            key={proposal.id}
            focusRipple
            aria-label={`${proposal.position}, ${proposal.name}`}
            aria-pressed={selected}
            onClick={() => onSelect(proposal.id)}
            sx={{
              position: 'absolute',
              left: percent(box.x),
              top: percent(box.y),
              width: percent(box.w),
              height: percent(box.h),
              minWidth: 44,
              minHeight: 44,
              border: selected ? 4 : 2,
              borderColor: color,
              borderRadius: 2,
              zIndex: selected ? 2 : 1,
              '&.Mui-focusVisible': { outline: '3px solid #fff', outlineOffset: 2 },
            }}
          >
            <Box
              component="span"
              aria-hidden
              sx={{
                position: 'absolute',
                left: -12,
                top: -12,
                width: { xs: 22, sm: 30 },
                height: { xs: 22, sm: 30 },
                borderRadius: '50%',
                display: 'grid',
                placeItems: 'center',
                bgcolor: color,
                color: needsYou(proposal) ? 'warning.contrastText' : '#211a00',
                fontWeight: 800,
                fontSize: { xs: 12, sm: 15 },
              }}
            >
              {proposal.position}
            </Box>
          </ButtonBase>
        );
      })}
    </Box>
  );
}
