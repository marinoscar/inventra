import { useCallback, useEffect, useState } from 'react';
import { Alert, Box, Button, Checkbox, CircularProgress, Container, FormControlLabel, Link, MenuItem, Paper, Stack, TextField, Typography } from '@mui/material';
import { usePlatformHost } from '@marinoscar/platform-web/core';
import { Link as RouterLink, useParams, useSearchParams } from 'react-router-dom';

import { listPlaces, listProperties, type Place, type Property } from './api';
import { errorMessage } from './errors';
import { Label } from './Label';
import { LABEL_SIZES, placesToLabel, type LabelSizeId } from './labels';
import { PrintLabels } from './PrintLabels';
import { fullPath, placesLabel, propertyUrl } from './tree';

const ALL = 'all';

/** `/properties/:propertyId/labels?place=<id>`: choose places and a size, then print. */
export function LabelsPage() {
  const { api } = usePlatformHost();
  const { propertyId = '' } = useParams();
  const [search, setSearch] = useSearchParams();
  const [data, setData] = useState<{ property: Property | undefined; places: Place[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [active, archived] = await Promise.all([listProperties(api), listProperties(api, true)]);
      const property = [...active, ...archived].find((item) => item.id === propertyId);
      setData({ property, places: property ? await listPlaces(api, property.id, true) : [] });
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [api, propertyId]);

  useEffect(() => {
    void load();
  }, [load]);

  const set = (name: string, value: string | null) =>
    setSearch(
      (current) => {
        const next = new URLSearchParams(current);
        if (value === null) next.delete(name);
        else next.set(name, value);
        return next;
      },
      { replace: true },
    );

  const rootId = search.get('place');
  const only = search.get('only') === '1';
  const requested = search.get('size') ?? '';
  const sizeId: LabelSizeId = Object.hasOwn(LABEL_SIZES, requested) ? (requested as LabelSizeId) : '62x29';
  const size = LABEL_SIZES[sizeId];

  const property = data?.property;
  const places = data?.places ?? [];
  const root = places.find((place) => place.id === rootId);
  const known = rootId === null || root !== undefined;
  const chosen = property && known ? placesToLabel(places, rootId, only) : [];

  const notice = error ? (
    <Alert
      severity="error"
      action={
        <Button color="inherit" onClick={() => void load()}>
          Retry
        </Button>
      }
    >
      {error}
    </Alert>
  ) : !data ? (
    <Box sx={{ display: 'grid', placeItems: 'center', py: 8 }}>
      <CircularProgress aria-label="Loading" />
    </Box>
  ) : !property || !known ? (
    <Alert severity="warning">
      This {property ? 'place' : 'property'} is not here.{' '}
      <Link component={RouterLink} to={property ? propertyUrl(property.id) : '/properties'}>
        Go back
      </Link>
    </Alert>
  ) : null;

  return (
    <Container maxWidth="lg" sx={{ py: { xs: 2, sm: 4 }, px: { xs: 0, sm: 2 } }}>
      <Stack spacing={2}>
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2, justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="h4" component="h1" sx={{ overflowWrap: 'anywhere' }}>
              {property && known ? `Labels for ${root?.name ?? property.name}` : 'Place labels'}
            </Typography>
            {property && known && <Typography color="text.secondary">{placesLabel(chosen.length)}. Scan one with a phone to open it.</Typography>}
          </Box>
          <Stack direction="row" spacing={1}>
            <Button variant="outlined" component={RouterLink} to={property ? propertyUrl(property.id, root?.id) : '/properties'} sx={{ minHeight: 44 }}>
              Cancel
            </Button>
            <Button variant="contained" onClick={() => window.print()} disabled={chosen.length === 0} sx={{ minHeight: 44 }}>
              Print
            </Button>
          </Stack>
        </Box>

        {notice ??
          (property && (
            <Box sx={{ display: 'grid', gap: 2, alignItems: 'start', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 1fr) 320px' } }}>
              <Stack spacing={2} sx={{ order: { md: 2 }, minWidth: 0 }}>
                <Paper variant="outlined" sx={{ p: 2, borderRadius: 3 }}>
                  <Stack spacing={2}>
                    <Typography variant="h6" component="h2">
                      Sheet
                    </Typography>
                    <TextField select label="Label size" value={sizeId} onChange={(e) => set('size', e.target.value)}>
                      {Object.entries(LABEL_SIZES).map(([id, option]) => (
                        <MenuItem key={id} value={id}>
                          {option.name}
                        </MenuItem>
                      ))}
                    </TextField>
                    <TextField select label="Places" value={rootId ?? ALL} onChange={(e) => set('place', e.target.value === ALL ? null : e.target.value)}>
                      <MenuItem value={ALL}>Everything in {property.name}</MenuItem>
                      {places.map((place) => (
                        <MenuItem key={place.id} value={place.id} sx={{ whiteSpace: 'normal' }}>
                          {fullPath(property, place)}
                          {only && place.id === rootId ? '' : ' and everything in it'}
                        </MenuItem>
                      ))}
                    </TextField>
                    {root && <FormControlLabel control={<Checkbox checked={only} onChange={(e) => set('only', e.target.checked ? '1' : null)} />} label="Only this place" />}
                  </Stack>
                </Paper>
                <Paper variant="outlined" sx={{ p: 2, borderRadius: 3 }}>
                  <Typography variant="h6" component="h2" gutterBottom>
                    What the code holds
                  </Typography>
                  <Typography color="text.secondary">
                    Only a link with a random id. Nobody learns anything from it without signing in to your household.
                  </Typography>
                  <Typography color="text.secondary" sx={{ mt: 1 }}>
                    Print at actual size (100%), not fitted to the page.
                  </Typography>
                </Paper>
              </Stack>
              <Paper component="section" aria-label="Preview" variant="outlined" sx={{ p: { xs: 1, sm: 2 }, borderRadius: 3, minWidth: 0 }}>
                {chosen.length === 0 ? (
                  <Typography color="text.secondary">No places to label yet.</Typography>
                ) : (
                  <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5, p: 1.5, borderRadius: 2, bgcolor: '#d9d9d4', overflowX: 'auto' }}>
                    {chosen.map((place) => (
                      <Label key={place.id} property={property} place={place} size={size} />
                    ))}
                  </Box>
                )}
              </Paper>
            </Box>
          ))}
      </Stack>
      {property && chosen.length > 0 && <PrintLabels property={property} places={chosen} size={size} />}
    </Container>
  );
}
