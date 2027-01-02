import { useState } from 'react';
import { Box, ButtonBase, Chip, Link, Popover, Stack, Typography } from '@mui/material';
import CheckIcon from '@mui/icons-material/Check';
import DescriptionOutlinedIcon from '@mui/icons-material/DescriptionOutlined';
import HelpOutlineIcon from '@mui/icons-material/HelpOutlineOutlined';
import RecordVoiceOverOutlinedIcon from '@mui/icons-material/RecordVoiceOverOutlined';
import { Link as RouterLink } from 'react-router-dom';

import { timeLabel, type Fact, type FactSource } from './itemApi';

// How one detail is known, in words and with an icon (never colour alone).

export const SOURCE_WORDS: Record<FactSource, string> = {
  inferred: 'Suggested',
  stated: 'You said so',
  read: 'Read from a document',
  observed: 'Checked',
};

const ICONS = { inferred: HelpOutlineIcon, stated: RecordVoiceOverOutlinedIcon, read: DescriptionOutlinedIcon, observed: CheckIcon };

const METHODS: Record<FactSource, string> = {
  inferred: 'Suggested, and nobody has checked it yet.',
  stated: 'A person said so.',
  read: 'Read from a document and confirmed.',
  observed: 'A person looked and confirmed it.',
};

/** A file that is linked to this detail. */
export interface Proof {
  evidenceId: string;
  linkId: string;
  title: string;
  page: number | null;
}

export const proofUrl = ({ evidenceId, linkId }: Pick<Proof, 'evidenceId' | 'linkId'>) => `/evidence/${evidenceId}?link=${linkId}`;

export function SourceBadge({ fact, proofs = [] }: { fact: Pick<Fact, 'source' | 'recordedBy' | 'recordedAt' | 'sourceUrl'>; proofs?: Proof[] }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const words = SOURCE_WORDS[fact.source];
  const Icon = ICONS[fact.source];
  const by = [fact.recordedBy && `By ${fact.recordedBy.name ?? 'a household member'}`, fact.recordedAt && timeLabel(fact.recordedAt)]
    .filter(Boolean)
    .join(', ');
  return (
    <>
      <ButtonBase focusRipple aria-haspopup="dialog" onClick={(e) => setAnchor(e.currentTarget)} sx={{ minHeight: 44, borderRadius: 4, '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main' } }}>
        <Chip component="span" size="small" variant="outlined" color={fact.source === 'inferred' ? 'warning' : 'default'} icon={<Icon aria-hidden />} label={words} sx={{ cursor: 'pointer' }} />
      </ButtonBase>
      <Popover
        open={anchor !== null}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{ paper: { role: 'dialog', 'aria-label': `Source: ${words}` } }}
      >
        <Stack spacing={0.5} sx={{ p: 2, maxWidth: 300, textAlign: 'left' }}>
          <Typography sx={{ fontWeight: 700 }}>{words}</Typography>
          <Typography variant="body2">{METHODS[fact.source]}</Typography>
          {by && (
            <Typography variant="body2" color="text.secondary">
              {by}
            </Typography>
          )}
          {fact.sourceUrl?.startsWith('https://') && (
            <Link href={fact.sourceUrl} target="_blank" rel="noopener noreferrer" sx={{ display: 'inline-flex', alignItems: 'center', minHeight: 44, overflowWrap: 'anywhere' }}>
              From the web: {new URL(fact.sourceUrl).hostname.replace(/^www\./, '')}
            </Link>
          )}
          {proofs.length === 0 ? (
            <Typography variant="body2" color="text.secondary">
              No file is linked to this detail.
            </Typography>
          ) : (
            proofs.map((proof) => (
              <Box key={proof.linkId}>
                <Link component={RouterLink} to={proofUrl(proof)} sx={{ display: 'inline-flex', alignItems: 'center', minHeight: 44 }}>
                  Open {proof.title}
                  {proof.page ? `, page ${proof.page}` : ''}
                </Link>
              </Box>
            ))
          )}
        </Stack>
      </Popover>
    </>
  );
}
