import { Alert, Box, Breadcrumbs, Button, Link, Paper, Stack, Typography } from '@mui/material';
import { Link as RouterLink } from 'react-router-dom';

import { PlaceToReview } from '../review/PlaceToReview';
import { AddThings, useAddWays } from './AddThings';
import { PLACE_KINDS, type Place, type Property } from './api';
import { placesLabel, propertyUrl } from './tree';

export interface PlaceActions {
  addInside: (place: Place) => void;
  rename: (place: Place) => void;
  move: (place: Place) => void;
  archive: (place: Place) => void;
  restore: (place: Place) => void;
  remove: (place: Place) => void;
  replaceLabel: (place: Place) => void;
}

export interface PlaceToolsProps {
  place: Place;
  /** Archived itself or inside something archived (or the property is). */
  archived: boolean;
  canWrite: boolean;
  /** May record a place from a photo. */
  canPhotograph: boolean;
  actions: PlaceActions;
}

export interface PlaceDetailProps extends PlaceToolsProps {
  property: Property;
  /** The place's ancestors, top first. */
  ancestors: Place[];
  /** The page's heading level for the name: 1 on a phone, 2 beside the tree. */
  headingLevel: 1 | 2;
}

const action = { minHeight: 44 } as const;

/** One place: name, path, counts and what waits. Beside the tree, its actions too. */
export function PlaceDetail({ property, ancestors, headingLevel, ...tools }: PlaceDetailProps) {
  const { place, archived } = tools;
  // Nothing more goes into an archived place.
  const adds = useAddWays().any && !archived;
  /** A phone has the place to itself: its things come before its actions, which follow them. */
  const phone = headingLevel === 1;
  return (
    <Paper component="section" variant="outlined" aria-label={place.name} sx={{ p: 2, borderRadius: 3 }}>
      <Stack spacing={1.5}>
        <Box sx={{ display: 'flex', gap: 2, alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <Box sx={{ minWidth: 0, flex: '1 1 220px' }}>
            <Typography variant={phone ? 'h4' : 'h5'} component={phone ? 'h1' : 'h2'} sx={{ overflowWrap: 'anywhere' }}>
              {place.name}
            </Typography>
            <Breadcrumbs aria-label="Path" separator="›" sx={{ overflowWrap: 'anywhere' }}>
              <Link component={RouterLink} to={propertyUrl(property.id)}>
                {property.name}
              </Link>
              {ancestors.map((ancestor) => (
                <Link key={ancestor.id} component={RouterLink} to={propertyUrl(property.id, ancestor.id)}>
                  {ancestor.name}
                </Link>
              ))}
              <Typography aria-current="page">{place.name}</Typography>
            </Breadcrumbs>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center', justifyContent: 'space-between' }}>
              <Typography color="text.secondary">
                {PLACE_KINDS[place.kind]}. {placesLabel(place.contents.places)} inside.
              </Typography>
              {/* A phone says what waits beside the counts; wider screens beside the button. */}
              {phone && <PlaceToReview placeId={place.id} />}
            </Box>
          </Box>
          {!phone && <PlaceToReview placeId={place.id} />}
          {adds && <AddThings key={place.id} targets={[{ id: place.id, name: place.name }]} />}
        </Box>
        {place.description && <Typography sx={{ overflowWrap: 'anywhere' }}>{place.description}</Typography>}
        {place.extraDetails.length > 0 && (
          <Box component="dl" sx={{ m: 0 }}>
            {place.extraDetails.map((detail) => (
              <Box key={detail.label} sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                <Typography component="dt" color="text.secondary">
                  {detail.label}:
                </Typography>
                <Typography component="dd" sx={{ m: 0, overflowWrap: 'anywhere' }}>
                  {detail.value}
                </Typography>
              </Box>
            ))}
          </Box>
        )}
        {archived && (
          <Alert severity="info">{place.archivedAt ? 'This place is archived.' : 'This place is inside something archived.'}</Alert>
        )}
        {!phone && <PlaceTools {...tools} />}
      </Stack>
    </Paper>
  );
}

/** What can be done to the place itself. */
export function PlaceTools({ place, archived, canWrite, canPhotograph, actions }: PlaceToolsProps) {
  const adds = useAddWays().any && !archived;
  if (!canWrite) return null;
  return (
    <Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: 'wrap' }} role="group" aria-label="Place actions">
      {!archived && (
        <Button variant={adds ? 'outlined' : 'contained'} sx={action} onClick={() => actions.addInside(place)}>
          Add place inside
        </Button>
      )}
      {!archived && canPhotograph && (
        <Button variant="outlined" component={RouterLink} to={`/capture?purpose=place&place=${place.id}`} sx={action}>
          Add a place inside from a photo
        </Button>
      )}
      <Button variant="outlined" sx={action} onClick={() => actions.rename(place)}>
        Edit
      </Button>
      <Button variant="outlined" sx={action} onClick={() => actions.move(place)}>
        Move
      </Button>
      {place.archivedAt ? (
        <Button variant="outlined" sx={action} onClick={() => actions.restore(place)}>
          Restore
        </Button>
      ) : (
        <Button variant="outlined" sx={action} onClick={() => actions.archive(place)}>
          Archive
        </Button>
      )}
      <Button variant="outlined" sx={action} onClick={() => actions.replaceLabel(place)}>
        Replace this label
      </Button>
      <Button variant="text" color="error" sx={action} onClick={() => actions.remove(place)}>
        Delete
      </Button>
    </Stack>
  );
}
