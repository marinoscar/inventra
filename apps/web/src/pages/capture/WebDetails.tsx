// What the web says about one product (`capture.lookup`), each value with its
// page (phone-one-thing.png, item-story.png). Nothing here is saved until added.
import { CATEGORIES } from '@app/shared';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import { Box, Checkbox, FormControlLabel, Link, Radio, RadioGroup, Stack, Typography } from '@mui/material';

import { Tag } from './Chip';

export interface WebValue {
  field: string;
  label: string;
  value: string | number | boolean;
  url: string;
  site: string;
  change: 'add' | 'replace' | 'differs';
  current: string | number | boolean | null;
  ticked: boolean;
}

export interface WebFound {
  lookupId: string;
  status: 'waiting' | 'done' | 'skipped' | 'failed';
  reason: string | null;
  choices: string[];
  choice: number | null;
  values: WebValue[];
}

export const WEB_REASONS: Record<string, string> = {
  TOO_VAGUE: 'Too little is known about it to look it up.',
  NOTHING_FOUND: 'Nothing certain was found on the web.',
  WEB_SEARCH_OFF: 'Web search is off. An administrator can turn it on in the AI settings.',
  WEB_SEARCH_UNSUPPORTED: 'The AI model in use cannot search the web.',
  AI_LIMIT: 'Details from the web stopped: the AI limit was reached.',
  AI_DISABLED: 'AI is off, so nothing was looked up.',
  AI_KEY_REQUIRED: 'An AI key is needed to look things up.',
};

const shown = ({ field, value }: Pick<WebValue, 'field' | 'value'>) => {
  if (field === 'categoryId') return CATEGORIES.find((category) => category.id === value)?.label ?? String(value);
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return String(value);
};

const https = (url: string) => (url.startsWith('https://') ? url : undefined);

function SiteLink({ url, site }: { url: string; site: string }) {
  return (
    <Link href={https(url)} target="_blank" rel="noopener noreferrer" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, minHeight: 44, overflowWrap: 'anywhere' }}>
      <OpenInNewIcon fontSize="inherit" aria-hidden />
      {site}
    </Link>
  );
}

export interface WebDetailsProps {
  web: WebFound;
  disabled?: boolean;
  onChoose: (choice: number) => void;
  onTick: (field: string, ticked: boolean) => void;
  /** A value that may not replace what is there is only shown, not ticked. */
  keepDiffering?: boolean;
}

export function WebDetails({ web, disabled, onChoose, onTick, keepDiffering }: WebDetailsProps) {
  if (web.status === 'waiting') {
    return (
      <Typography role="status" color="text.secondary">
        Looking it up on the web
      </Typography>
    );
  }
  if (web.reason) {
    return <Typography color="text.secondary">{WEB_REASONS[web.reason] ?? 'It could not be looked up on the web.'}</Typography>;
  }
  if (web.choices.length === 0 && web.values.length === 0) return null;
  return (
    <Box component="section" aria-label="Found on the web">
      <Typography component="h3" sx={{ fontWeight: 700 }}>
        {web.values.length ? `${web.values.length} found on the web` : 'Found on the web'}
      </Typography>
      {web.choices.length > 0 && (
        <RadioGroup aria-label="Which one is it?" value={web.choice ?? ''} onChange={(event) => onChoose(Number(event.target.value))}>
          <Typography color="warning.main">Which one is it?</Typography>
          {web.choices.map((label, index) => (
            <FormControlLabel key={label} value={index} disabled={disabled} control={<Radio />} label={label} sx={{ minHeight: 44 }} />
          ))}
        </RadioGroup>
      )}
      <Box component="ul" sx={{ m: 0, p: 0, listStyle: 'none' }}>
        {web.values.map((each) => {
          const differs = each.change === 'differs';
          return (
            <Box component="li" key={each.field} sx={{ display: 'flex', gap: 1, py: 1, borderTop: 1, borderColor: 'divider', minWidth: 0 }}>
              <Checkbox
                checked={each.ticked && !(differs && keepDiffering)}
                disabled={disabled || (differs && keepDiffering)}
                onChange={(event) => onTick(each.field, event.target.checked)}
                slotProps={{ input: { 'aria-label': `Use ${each.label} from the web` } }}
                sx={{ width: 44, height: 44, ml: -1, flexShrink: 0 }}
              />
              <Box sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
                <Typography sx={{ fontWeight: 700 }}>{each.label}</Typography>
                <Typography component="div" variant="body2" color="text.secondary">
                  {each.value === each.url ? null : `${shown(each)} `}
                  {differs && each.current !== null && `Yours: ${shown({ field: each.field, value: each.current })}. `}
                  <SiteLink url={each.url} site={each.site} />
                </Typography>
              </Box>
              {differs && (
                <Stack sx={{ justifyContent: 'center' }}>
                  <Tag tone="warning">{keepDiffering ? 'Yours is kept' : 'Which is right?'}</Tag>
                </Stack>
              )}
            </Box>
          );
        })}
      </Box>
    </Box>
  );
}
