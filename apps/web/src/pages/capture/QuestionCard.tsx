import { Button, Paper, Stack, Typography } from '@mui/material';

import type { Proposal } from './api';
import { Tag } from './Chip';

export interface QuestionCardProps {
  proposal: Proposal;
  busy: boolean;
  onAnswer: (optionId: string) => void;
  onOther: () => void;
}

const action = { minHeight: 44 } as const;

/** One question: the choices first, then "Something else". */
export function QuestionCard({ proposal, busy, onAnswer, onOther }: QuestionCardProps) {
  const question = proposal.question!;
  const heading = `question-${proposal.id}`;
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
      </Stack>
    </Paper>
  );
}
