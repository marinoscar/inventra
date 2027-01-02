import { Alert, Box, Breadcrumbs, Button, Link, Paper, Stack, Typography } from '@mui/material';
import { Link as RouterLink } from 'react-router-dom';

import { AddThings, useAddWays } from './AddThings';
import { PLACE_KINDS, type Place, type Property } from './api';
import { labelsUrl, placesLabel, propertyUrl } from './tree';

export interface PlaceActions {
  addInside: (place: Place) => void;
  rename: (place: Place) => void;
  move: (place: Place) => void;
  archive: (place: Place) => void;
  restore: (place: Place) => void;
  remove: (place: Place) => void;
  replaceLabel: (place: Place) => void;
}

export interface PlaceDetailProps {
  property: Property;
  place: Place;
  /** The place's ancestors, top first. */
  ancestors: Place[];
  /** Archived itself or inside something archived (or the property is). */
  archived: boolean;
  canWrite: boolean;
  /** May record a place from a photo. */
  canPhotograph: boolean;
  actions: PlaceActions;
  /** The page's heading level for the name: 1 on a phone, 2 beside the tree. */
  headingLevel: 1 | 2;
}

const action = { minHeight: 44 } as const;

/** One place: name, path, counts and actions. */
export function PlaceDetail({ property, place, ancestors, archived, canWrite, canPhotograph, actions, headingLevel }: PlaceDetailProps) {
  // Nothing more goes into an archived place.
  const adds = useAddWays().any && !archived;
  return (
    <Paper component="section" variant="outlined" aria-label={place.name} sx={{ p: 2, borderRadius: 3 }}>
      <Stack spacing={1.5}>
        <Box sx={{ display: 'flex', gap: 2, alignItems: 'flex-start', justifyContent: 'space-between' }}>
          <Box sx={{ minWidth: 0 }}>
            <Typography variant={headingLevel === 1 ? 'h4' : 'h5'} component={headingLevel === 1 ? 'h1' : 'h2'} sx={{ overflowWrap: 'anywhere' }}>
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
            <Typography color="text.secondary">
              {PLACE_KINDS[place.kind]}. {placesLabel(place.contents.places)} inside.
            </Typography>
          </Box>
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
        {/* A phone's place screen has no property header, so printing is offered here too (reading is enough). */}
        {headingLevel === 1 && (
          <Box>
            <Button variant="outlined" component={RouterLink} to={labelsUrl(property.id, place.id)} sx={action}>
              Print labels
            </Button>
          </Box>
        )}
        {canWrite && (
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
        )}
      </Stack>
    </Paper>
  );
}
