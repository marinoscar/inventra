import { Box, Chip, Stack, Typography } from '@mui/material';
import { alpha } from '@mui/material/styles';
import { Link as RouterLink } from 'react-router-dom';

import { Picture } from '../../pictures/Picture';
import type { SearchResult } from './searchApi';

export const resultHref = ({ productId, assetId }: Pick<SearchResult, 'productId' | 'assetId'>) =>
  assetId ? `/inventory/assets/${assetId}` : `/inventory/products/${productId}`;

/** The place last used on this device: its id, and its names from the property down. */
export interface Here {
  id: string;
  path: string[];
}

const shared = (a: readonly string[], b: readonly string[]) => {
  let at = 0;
  while (at < a.length && a[at] === b[at]) at += 1;
  return at;
};

/**
 * "Garage, Workbench and 2 more places", the closest to where you last were first.
 * The property is named only when it is not the first one, or when one name says too little.
 */
export function where(result: Pick<SearchResult, 'places' | 'totalQuantity'>, firstProperty?: string, here?: Here | null): string {
  const near = (place: SearchResult['places'][number]) => (!here ? 0 : place.id === here.id ? Infinity : shared(place.path, here.path));
  const [first, ...others] = [...result.places]
    .sort((a, b) => near(b) - near(a))
    .map(({ path }) => {
      if (path.length === 2) return `${path[1]}, ${path[0]}`;
      return (path[0] === firstProperty ? path.slice(1) : path).join(', ');
    });
  if (first === undefined) return result.totalQuantity > 0 ? 'No place yet' : 'None on hand';
  return others.length ? `${first} and ${others.length} more ${others.length === 1 ? 'place' : 'places'}` : first;
}

export const amount = ({ totalQuantity, unit }: Pick<SearchResult, 'totalQuantity' | 'unit'>) =>
  unit === 'each' ? String(totalQuantity) : `${totalQuantity} ${unit}`;

/** One found thing; the whole row opens it. `strong` chips are for the best matches. */
export function ResultRow({ result, place, strong }: { result: SearchResult; place: string; strong: boolean }) {
  return (
    <Box
      component={RouterLink}
      to={resultHref(result)}
      data-result
      sx={{ display: 'flex', alignItems: 'center', gap: 2, py: 2, minHeight: 44, color: 'text.primary', textDecoration: 'none', borderBottom: 1, borderColor: 'divider', '&:last-of-type': { borderBottom: 0 } }}
    >
      <Picture picture={result.picture} alt={result.name} use="list" categoryId={result.category} />
      <Box sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
        <Typography sx={{ fontWeight: 700 }}>{result.name}</Typography>
        <Typography variant="body2" color="text.secondary">
          {place}
        </Typography>
        <Stack direction="row" useFlexGap spacing={0.5} sx={{ flexWrap: 'wrap', mt: 0.5 }}>
          {result.reasons.map((reason) => (
            <Chip key={reason} size="small" label={reason} sx={strong ? softYellow : softGrey} />
          ))}
        </Stack>
      </Box>
      <Typography variant="h6" component="span">
        {amount(result)}
      </Typography>
    </Box>
  );
}

const chip = { maxWidth: '100%', fontWeight: 600 } as const;
export const softYellow = { ...chip, color: 'primary.main', bgcolor: (theme: { palette: { primary: { main: string } } }) => alpha(theme.palette.primary.main, 0.18) };
export const softGrey = { ...chip, bgcolor: 'action.selected' };
