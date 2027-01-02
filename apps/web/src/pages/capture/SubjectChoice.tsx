import { Box, Typography } from '@mui/material';
import { alpha } from '@mui/material/styles';
import ContentCopyOutlinedIcon from '@mui/icons-material/ContentCopyOutlined';
import HomeOutlinedIcon from '@mui/icons-material/HomeOutlined';
import Inventory2OutlinedIcon from '@mui/icons-material/Inventory2Outlined';

import type { CaptureSubject } from './api';
import { hidden } from './hidden';

export type Choice = CaptureSubject | 'place';

const CHOICES = [
  { value: 'one', title: 'One thing', text: 'Every photo is the same item: front, back, label, box', Icon: Inventory2OutlinedIcon },
  { value: 'several', title: 'Several things', text: 'Different items. Some can have more than one photo', Icon: ContentCopyOutlinedIcon },
  { value: 'place', title: 'A place', text: 'A room, shelf or cabinet', Icon: HomeOutlinedIcon },
] as const;

/** "What is in the photos?": real radio buttons, drawn as cards. */
export function SubjectChoice({ value, onChange, withPlace }: { value: Choice; onChange: (value: Choice) => void; withPlace: boolean }) {
  return (
    <Box component="fieldset" sx={{ border: 0, m: 0, p: 0, minWidth: 0 }}>
      <Typography component="legend" sx={{ p: 0, mb: 1.5, fontWeight: 700, fontSize: '1.05rem' }}>
        What is in the photos?
      </Typography>
      <Box sx={{ display: 'grid', gap: 1.5 }}>
        {CHOICES.filter((each) => withPlace || each.value !== 'place').map(({ value: each, title, text, Icon }) => {
          const on = each === value;
          return (
            <Box
              key={each}
              component="label"
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 2,
                p: 2,
                minHeight: 76,
                borderRadius: '16px',
                cursor: 'pointer',
                bgcolor: 'background.paper',
                border: 2,
                borderColor: on ? 'primary.main' : 'transparent',
                '&:has(input:focus-visible)': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 },
              }}
            >
              <Box component="input" type="radio" name="subject" value={each} checked={on} onChange={() => onChange(each)} aria-label={title} aria-describedby={`subject-${each}`} sx={hidden} />
              <Box
                aria-hidden
                sx={(theme) => ({ width: 44, height: 44, flexShrink: 0, borderRadius: '12px', display: 'grid', placeItems: 'center', color: on ? 'primary.main' : 'text.secondary', bgcolor: on ? alpha(theme.palette.primary.main, 0.18) : 'transparent' })}
              >
                <Icon />
              </Box>
              <Box sx={{ minWidth: 0 }}>
                <Typography sx={{ fontWeight: 700 }}>{title}</Typography>
                <Typography id={`subject-${each}`} color="text.secondary" variant="body2">
                  {text}
                </Typography>
              </Box>
            </Box>
          );
        })}
      </Box>
    </Box>
  );
}
