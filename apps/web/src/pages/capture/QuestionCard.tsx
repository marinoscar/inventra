import { useRef } from 'react';
import { Alert, Button, CircularProgress, Paper, Stack, Typography } from '@mui/material';
import PhotoCameraOutlinedIcon from '@mui/icons-material/PhotoCameraOutlined';

import type { Proposal } from './api';
import { Tag } from './Chip';
import { hidden } from './hidden';

/** How a photo added to an item is doing: on its way, being read, or not read. */
export interface LabelState {
  state: 'sending' | 'reading' | 'failed' | null;
  /** Why it failed, when the upload or the request said. */
  message?: string;
}

export interface QuestionCardProps {
  proposal: Proposal;
  busy: boolean;
  onAnswer: (optionId: string) => void;
  onOther: () => void;
  label: LabelState;
  /** Not given when the person may not store photos. */
  onPhoto?: (file: File) => void;
  /** Inside an item's own card: no box of its own, and no "About 3, name". */
  embedded?: boolean;
  /** One per line and full width, for a screen with only this question. */
  stacked?: boolean;
}

const action = { minHeight: 44 } as const;

/** One question: the choices first, then "Something else", then a photo of the label. */
export function QuestionCard({ proposal, busy, onAnswer, onOther, label, onPhoto, embedded = false, stacked = false }: QuestionCardProps) {
  const question = proposal.question!;
  // The other kinds are about photos: their own options are all there is.
  const choice = question.kind === 'choice';
  const detail = question.detail ?? (embedded || !choice ? null : `About ${proposal.position}, ${proposal.name}.`);
  const heading = `question-${proposal.id}`;
  const input = useRef<HTMLInputElement>(null);
  const working = label.state === 'sending' || label.state === 'reading';
  return (
    <Paper
      variant="outlined"
      component="section"
      aria-labelledby={heading}
      sx={embedded ? { border: 0, p: 0, bgcolor: 'transparent', backgroundImage: 'none' } : { p: { xs: 2, sm: 3 }, borderRadius: 3 }}
    >
      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 1, mb: 1 }}>
        <Typography id={heading} variant="h6" component="h3">
          {question.text}
        </Typography>
        <Tag tone="warning">Needs you</Tag>
      </Stack>
      {detail && (
        <Typography color="text.secondary" sx={{ mb: 2 }}>
          {detail}
        </Typography>
      )}
      <LabelStatus label={label} />
      <Stack direction={stacked ? 'column' : 'row'} useFlexGap sx={{ flexWrap: 'wrap', gap: 1.5 }}>
        {question.options.map((option, index) => (
          <Button
            key={option.id}
            variant={index === 0 ? 'contained' : 'outlined'}
            color={index === 0 ? 'primary' : 'inherit'}
            disabled={busy}
            onClick={() => onAnswer(option.id)}
            sx={action}
          >
            {option.label}
          </Button>
        ))}
        {choice && (
          <Button variant="outlined" color="inherit" disabled={busy} onClick={onOther} sx={action}>
            Something else
          </Button>
        )}
        {choice && onPhoto && (
          <>
            <Button variant="outlined" color="inherit" startIcon={<PhotoCameraOutlinedIcon />} disabled={busy || working} onClick={() => input.current?.click()} sx={action}>
              Photo of the label
            </Button>
            <input
              ref={input}
              type="file"
              accept="image/*"
              aria-label="Choose a photo of the label"
              tabIndex={-1}
              style={hidden}
              onChange={(event) => {
                const file = event.target.files?.[0];
                // The same file chosen again is a new try.
                event.target.value = '';
                if (file) onPhoto(file);
              }}
            />
          </>
        )}
      </Stack>
    </Paper>
  );
}

export function LabelStatus({ label, asked = true }: { label: LabelState; asked?: boolean }) {
  if (label.state === 'failed') {
    return (
      <Alert severity="error" sx={{ mb: 2 }}>
        {label.message ?? 'The photo could not be read.'} Try another photo{asked ? ', or answer here' : ''}.
      </Alert>
    );
  }
  if (!label.state) return null;
  return (
    <Stack direction="row" role="status" sx={{ alignItems: 'center', gap: 1.5, mb: 2 }}>
      <CircularProgress size={20} aria-label="Working" />
      <Typography>{label.state === 'sending' ? 'Sending the photo' : 'Reading the photo'}</Typography>
    </Stack>
  );
}
