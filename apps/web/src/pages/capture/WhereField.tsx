import { useEffect, useState } from 'react';
import { Alert, Box, Button, Stack, TextField, Typography } from '@mui/material';
import { usePlatformHost } from '@marinoscar/platform-web/core';

import { createPlace } from '../properties/api';
import { errorMessage } from '../properties/errors';
import { matchPlaces, offerNewPlaces, placeLabel, type NewPlaceOffer } from './placeWords';
import { lastPlaceId, type Places } from './usePlaces';

export interface WhereValue {
  placeId: string | null;
  /** Words are typed that name no single place yet. */
  unresolved: boolean;
}

export interface WhereFieldProps {
  label: string;
  places: Places;
  value: WhereValue;
  onChange: (value: WhereValue) => void;
  /** What to show for `value.placeId` before the places have loaded. */
  known?: { propertyName: string; path: string[] } | null;
}

const button = { minHeight: 44, textAlign: 'left' } as const;

/** Where things go, said in words: one place fits, two are offered, none can be created. */
export function WhereField({ label, places, value, onChange, known }: WhereFieldProps) {
  const { api, viewer } = usePlatformHost();
  /** What the person typed; null: they have not, so the place is shown in full. */
  const [text, setText] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const current = places.options.find((option) => option.placeId === value.placeId);
  const full = current?.label ?? (value.placeId && known ? placeLabel(known.propertyName, known.path) : '');
  const found = text !== null && value.unresolved ? matchPlaces(places.options, text) : [];
  const preferred = places.options.find((option) => option.placeId === (value.placeId ?? lastPlaceId()))?.propertyId;
  const none = text !== null && value.unresolved && places.loaded && found.length === 0;
  const offers = none && viewer.hasPermission('places:write') ? offerNewPlaces(places.options, places.properties, text, preferred) : [];

  // Typed before the places had loaded: take the one that fits once they have.
  const only = found.length === 1 ? found[0]!.placeId : null;
  useEffect(() => {
    if (only) onChange({ placeId: only, unresolved: false });
    // Only a newly found match matters, not a new callback.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [only]);

  const type = (next: string) => {
    setText(next);
    setFailure(null);
    const matches = matchPlaces(places.options, next);
    if (next.trim() === '') onChange({ placeId: null, unresolved: false });
    else if (matches.length === 1) onChange({ placeId: matches[0]!.placeId, unresolved: false });
    else onChange({ placeId: value.placeId, unresolved: true });
  };

  const choose = (placeId: string) => {
    setText(null);
    onChange({ placeId, unresolved: false });
  };

  const create = async (offer: NewPlaceOffer) => {
    setCreating(true);
    setFailure(null);
    try {
      const place = await createPlace(api, { propertyId: offer.propertyId, parentId: offer.parentId, name: offer.name, kind: 'other' });
      await places.load();
      choose(place.id);
    } catch (e) {
      setFailure(errorMessage(e));
    }
    setCreating(false);
  };

  return (
    <Stack spacing={1}>
      <TextField
        label={label}
        value={text ?? full}
        onChange={(event) => type(event.target.value)}
        placeholder="garage, or top shelf in the pantry"
        autoComplete="off"
        fullWidth
        helperText={text !== null && !value.unresolved && current ? current.label : undefined}
        slotProps={{ formHelperText: { role: 'status' }, htmlInput: { maxLength: 200 }, inputLabel: { shrink: true } }}
      />
      {places.error && (
        <Alert
          severity="error"
          action={
            <Button color="inherit" onClick={() => void places.load()} sx={button}>
              Retry
            </Button>
          }
        >
          The places did not load. {places.error}
        </Alert>
      )}
      <Box role="status">
        {found.length > 1 && (
          <>
            <Typography variant="body2" color="warning.main" sx={{ mb: 1 }}>
              Which one?
            </Typography>
            <Stack direction="row" useFlexGap sx={{ flexWrap: 'wrap', gap: 1 }}>
              {found.slice(0, 5).map((option) => (
                <Button key={option.placeId} variant="outlined" color="inherit" onClick={() => choose(option.placeId)} sx={button}>
                  {option.label}
                </Button>
              ))}
            </Stack>
            {found.length > 5 && (
              <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                {found.length - 5} more. Type more of the name.
              </Typography>
            )}
          </>
        )}
        {none && (
          <Stack direction="row" useFlexGap sx={{ flexWrap: 'wrap', gap: 1 }}>
            {offers.length === 0 && (
              <Typography variant="body2" color="warning.main">
                No place has that name.
              </Typography>
            )}
            {offers.map((offer) => (
              <Button
                key={`${offer.propertyId}:${offer.parentId}`}
                variant="outlined"
                color="inherit"
                disabled={creating}
                onClick={() => void create(offer)}
                sx={button}
              >
                Create {offer.name} in {offer.inside}?
              </Button>
            ))}
          </Stack>
        )}
      </Box>
      {failure && <Alert severity="error">{failure}</Alert>}
    </Stack>
  );
}
