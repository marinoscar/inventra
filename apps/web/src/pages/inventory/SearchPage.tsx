import { useEffect, useState, type FormEvent } from 'react';
import { Alert, Box, Button, Chip, CircularProgress, Container, MenuItem, Stack, TablePagination, TextField, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import PhotoCameraOutlinedIcon from '@mui/icons-material/PhotoCameraOutlined';
import SearchIcon from '@mui/icons-material/Search';
import { CATEGORIES } from '@app/shared';
import { usePlatformHost } from '@marinoscar/platform-web/core';
import { Link as RouterLink, useSearchParams } from 'react-router-dom';

import { Picture } from '../../pictures/Picture';
import { listProperties, type Property } from '../properties/api';
import { errorMessage } from '../properties/errors';
import { Card } from './Card';
import { search, type SearchList, type SearchResult } from './searchApi';

const ACTION = { minHeight: 44 } as const;

/** "Utility room, shelf B and 2 more places"; the property is named only when it is not the first one. */
function where(result: SearchResult, firstProperty: string | undefined): string {
  const [first, ...others] = result.places.map(({ path }) => (path[0] === firstProperty ? path.slice(1) : path).join(', '));
  if (first === undefined) return result.totalQuantity > 0 ? 'No place yet' : 'None on hand';
  return others.length ? `${first} and ${others.length} more ${others.length === 1 ? 'place' : 'places'}` : first;
}

function Row({ result, firstProperty }: { result: SearchResult; firstProperty: string | undefined }) {
  const matched = result.matchedOn.map((field) => field.label.toLowerCase()).join(', ');
  return (
    <Box
      component={RouterLink}
      to={result.assetId ? `/inventory/assets/${result.assetId}` : `/inventory/products/${result.productId}`}
      sx={{ display: 'flex', alignItems: 'center', gap: 2, py: 2, minHeight: 44, color: 'text.primary', textDecoration: 'none', borderBottom: 1, borderColor: 'divider', '&:last-of-type': { borderBottom: 0 } }}
    >
      <Picture picture={result.picture} alt={result.name} use="list" categoryId={result.category} />
      <Box sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
        <Typography sx={{ fontWeight: 700 }}>{result.name}</Typography>
        <Typography variant="body2" color="text.secondary">
          {where(result, firstProperty)}
          {matched && `. Matched: ${matched}`}
        </Typography>
      </Box>
      {result.tier === 'exact' ? (
        <Typography variant="h6" component="span">
          {result.unit === 'each' ? result.totalQuantity : `${result.totalQuantity} ${result.unit}`}
        </Typography>
      ) : (
        <Chip size="small" label="Related" />
      )}
    </Box>
  );
}

/** The words to look for. Submitted, not searched letter by letter: a half-typed word is not a typing mistake. */
function SearchBox({ value, onSearch }: { value: string; onSearch: (q: string) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSearch(text.trim());
  };
  return (
    <Box component="form" role="search" onSubmit={submit} sx={{ display: 'flex', gap: 1, mb: 2 }}>
      <TextField type="search" label="Search your things" value={text} onChange={(event) => setText(event.target.value)} fullWidth autoFocus={!value} slotProps={{ htmlInput: { maxLength: 300 } }} />
      <Button type="submit" variant="contained" startIcon={<SearchIcon />} sx={ACTION}>
        Search
      </Button>
    </Box>
  );
}

/** Find a thing by its name or traits. The address holds the words and the choices. */
export function SearchPage() {
  const { api, viewer } = usePlatformHost();
  const [address, setAddress] = useSearchParams();
  const [list, setList] = useState<(SearchList & { query: string }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [properties, setProperties] = useState<Property[]>([]);

  const q = address.get('q') ?? '';
  const category = address.get('category') ?? '';
  const propertyId = address.get('propertyId') ?? '';
  const query = address.toString();
  const asked = Boolean(q || category || propertyId);

  /** A new choice starts again at the first page. */
  const change = (name: string, value: string) =>
    setAddress((current) => {
      const next = new URLSearchParams(current);
      if (name !== 'page') next.delete('page');
      if (value) next.set(name, value);
      else next.delete(name);
      return next;
    });

  useEffect(() => {
    setError(null);
    if (!asked) return;
    let current = true;
    search(api, new URLSearchParams(query))
      .then((result) => current && setList({ ...result, query }))
      .catch((e: unknown) => current && setError(errorMessage(e)));
    return () => {
      current = false;
    };
  }, [api, query, asked, attempt]);

  useEffect(() => {
    let current = true;
    listProperties(api)
      .then((result) => current && setProperties(result))
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [api]);

  const found = asked && list?.query === query ? list : null;
  const firstProperty = properties[0]?.name;

  const group = (title: string, tier: SearchResult['tier'], total: number) => {
    const rows = found?.items.filter((result) => result.tier === tier) ?? [];
    if (rows.length === 0) return null;
    return (
      <Card title={title}>
        <Typography variant="body2" color="text.secondary" sx={{ pt: 1 }}>
          {total} {total === 1 ? 'item' : 'items'}
        </Typography>
        {rows.map((result) => (
          <Row key={`${result.productId}:${result.assetId ?? ''}`} result={result} firstProperty={firstProperty} />
        ))}
      </Card>
    );
  };

  const results = () => {
    if (!asked) return <Typography color="text.secondary">Type a name, a trait such as E26 or 8 W, a code, or a place.</Typography>;
    if (error) {
      return (
        <Alert severity="error" action={<Button color="inherit" onClick={() => setAttempt((n) => n + 1)} sx={ACTION}>Retry</Button>}>
          The search did not run. {error}
        </Alert>
      );
    }
    if (!found) {
      return (
        <Box sx={{ display: 'grid', placeItems: 'center', py: 8 }}>
          <CircularProgress aria-label="Loading" />
        </Box>
      );
    }
    if (found.total === 0) return <Alert severity="info">Nothing matches. Try fewer words, or add it.</Alert>;
    return (
      <>
        {group('Exact matches', 'exact', found.exactTotal)}
        {group('Related', 'related', found.total - found.exactTotal)}
        {found.totalPages > 1 && (
          <TablePagination
            component="div"
            count={found.total}
            page={found.page - 1}
            rowsPerPage={found.pageSize}
            rowsPerPageOptions={[found.pageSize]}
            onPageChange={(_, page) => change('page', page ? String(page + 1) : '')}
          />
        )}
      </>
    );
  };

  return (
    <Container maxWidth="lg" sx={{ py: { xs: 2, md: 4 } }}>
      <Typography variant="h4" component="h1">
        Search
      </Typography>
      <Typography color="text.secondary" aria-live="polite" sx={{ mb: 2 }}>
        {found ? `${found.total} ${found.total === 1 ? 'result' : 'results'}${q && ` for "${q}"`}` : 'Finds with a typing mistake, and with AI off.'}
      </Typography>
      <SearchBox value={q} onSearch={(next) => change('q', next)} />
      {found && found.understood.length > 0 && (
        <Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: 'wrap', mb: 2 }} aria-label="Understood">
          {found.understood.map((fact) => (
            <Chip
              key={fact.text}
              label={`${fact.label}: ${fact.value}`}
              onDelete={() => change('q', q.replace(fact.text, ' ').replace(/\s+/g, ' ').trim())}
              sx={{ height: 44, borderRadius: 22 }}
            />
          ))}
        </Stack>
      )}
      <Box sx={{ display: 'grid', gap: 3, gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 1fr) 360px' }, alignItems: 'start' }}>
        <Stack spacing={3}>{results()}</Stack>
        <Stack spacing={3}>
          <Card title="Not here?">
            <Typography variant="body2" color="text.secondary" sx={{ py: 1.5 }}>
              Take a photo or add it by hand.
            </Typography>
            <Stack spacing={1}>
              {viewer.hasPermission('capture:use') && (
                <Button component={RouterLink} to="/capture" variant="contained" startIcon={<PhotoCameraOutlinedIcon />} sx={ACTION}>
                  Capture it
                </Button>
              )}
              {viewer.hasPermission('inventory:write') && (
                <Button component={RouterLink} to="/inventory/new" variant="outlined" startIcon={<AddIcon />} sx={ACTION}>
                  Add by hand
                </Button>
              )}
            </Stack>
          </Card>
          <Card title="Narrow it down">
            <Stack spacing={2} sx={{ pt: 2 }}>
              <TextField select label="Category" value={category} onChange={(event) => change('category', event.target.value)} slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}>
                <MenuItem value="">Any</MenuItem>
                {CATEGORIES.map((each) => (
                  <MenuItem key={each.id} value={each.id}>
                    {each.label}
                  </MenuItem>
                ))}
              </TextField>
              <TextField select label="Property" value={properties.some((each) => each.id === propertyId) ? propertyId : ''} onChange={(event) => change('propertyId', event.target.value)} slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}>
                <MenuItem value="">Any</MenuItem>
                {properties.map((each) => (
                  <MenuItem key={each.id} value={each.id}>
                    {each.name}
                  </MenuItem>
                ))}
              </TextField>
            </Stack>
          </Card>
        </Stack>
      </Box>
    </Container>
  );
}
