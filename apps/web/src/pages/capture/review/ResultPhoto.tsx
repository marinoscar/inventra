// The photo with its numbered boxes, and the others in a row under it.
import { Box, ButtonBase } from '@mui/material';

import { Picture } from '../../../pictures/Picture';
import type { Capture, CapturePhoto } from '../api';
import { isOpen } from '../display';
import { PhotoWithBoxes } from '../PhotoWithBoxes';
import type { ReviewState } from './useReview';

/** A photo keeps its number when another leaves, so "of N" is said only while they still run from 1 to N. */
export function photoAlt(capture: Capture, { position }: CapturePhoto) {
  const inOrder = capture.photos.every((each, index) => each.position === index + 1);
  return capture.photos.length > 1 ? `Photo ${position}${inOrder ? ` of ${capture.photos.length}` : ''}` : 'Your photo';
}

export function ResultPhoto({ r }: { r: ReviewState }) {
  const { capture } = r;
  const photo = capture.photos.find((each) => each.id === r.photoId) ?? capture.photos[0];
  if (!photo) return null;
  const choose = (proposalId: string) => {
    const next = r.selected === proposalId ? null : proposalId;
    r.setSelected(next);
    const on = r.proposals.find((each) => each.id === next)?.photoId;
    if (on) r.setPhotoId(on);
  };
  return (
    <Box>
      <PhotoWithBoxes
        photo={photo}
        proposals={capture.purpose === 'place' ? [] : capture.proposals.filter((each) => isOpen(each) && each.photoId === photo.id)}
        selectedId={r.selected}
        onSelect={choose}
        alt={photoAlt(capture, photo)}
      />
      {capture.photos.length > 1 && (
        <Box role="group" aria-label="Photos" sx={{ display: 'flex', gap: 1, overflowX: 'auto', py: 1.5, px: 0.5 }}>
          {capture.photos.map((each) => (
            <ButtonBase
              key={each.id}
              focusRipple
              aria-label={photoAlt(capture, each)}
              aria-pressed={each.id === photo.id}
              onClick={() => r.setPhotoId(each.id)}
              sx={{ borderRadius: '14px', p: '2px', border: 2, borderColor: each.id === photo.id ? 'primary.main' : 'transparent', '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main' } }}
            >
              <Box component="span" aria-hidden sx={{ display: 'block' }}>
                <Picture picture={each.picture} alt="" use="list" retry={false} sx={{ width: 56 }} />
              </Box>
            </ButtonBase>
          ))}
        </Box>
      )}
    </Box>
  );
}
