import { useRef } from 'react';
import { Alert, Button, CircularProgress, Paper, Stack, Typography } from '@mui/material';
import PhotoCameraOutlinedIcon from '@mui/icons-material/PhotoCameraOutlined';

import type { Proposal } from './api';
import { Tag } from './Chip';
import { hidden } from './hidden';

/** How the photo of the label is doing: on its way, being read, or not read. */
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
}

const action = { minHeight: 44 } as const;

/** One question: the choices first, then "Something else", then a photo of the label. */
export function QuestionCard({ proposal, busy, onAnswer, onOther, label, onPhoto }: QuestionCardProps) {
  const question = proposal.question!;
  const heading = `question-${proposal.id}`;
  const input = useRef<HTMLInputElement>(null);
  const working = label.state === 'sending' || label.state === 'reading';
  return (
    <Paper variant="outlined" component="section" aria-labelledby={heading} sx={{ p: { xs: 2, sm: 3 }, borderRadius: 3 }}>
      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 1, mb: 1 }}>
        <Typography id={heading} variant="h6" component="h3">
          {question.text}
        </Typography>
        <Tag tone="warning">Needs you</Tag>
      </Stack>
      <Typography color="text.secondary" sx={{ mb: 2 }}>
        {question.detail ?? `About ${proposal.position}, ${proposal.name}.`}
      </Typography>
      <LabelStatus label={label} />
      <Stack direction="row" useFlexGap sx={{ flexWrap: 'wrap', gap: 1.5 }}>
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
        <Button variant="outlined" color="inherit" disabled={busy} onClick={onOther} sx={action}>
          Something else
        </Button>
        {onPhoto && (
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

export function LabelStatus({ label }: { label: LabelState }) {
  if (label.state === 'failed') {
    return (
      <Alert severity="error" sx={{ mb: 2 }}>
        {label.message ?? 'The label could not be read.'} Try another photo, or answer here.
      </Alert>
    );
  }
  if (!label.state) return null;
  return (
    <Stack direction="row" role="status" sx={{ alignItems: 'center', gap: 1.5, mb: 2 }}>
      <CircularProgress size={20} aria-label="Working" />
      <Typography>{label.state === 'sending' ? 'Sending the photo' : 'Reading the label'}</Typography>
    </Stack>
  );
}
