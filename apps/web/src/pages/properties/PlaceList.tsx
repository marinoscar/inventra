import { Avatar, Chip, List, ListItemAvatar, ListItemButton, ListItemText, Typography } from '@mui/material';
import PlaceOutlinedIcon from '@mui/icons-material/PlaceOutlined';
import { Link as RouterLink } from 'react-router-dom';

import type { Place } from './api';
import { placesLabel, propertyUrl } from './tree';

/** The places directly inside something: tap one to go in (the phone layout). */
export function PlaceList({ label, places, archivedIds }: { label: string; places: Place[]; archivedIds: ReadonlySet<string> }) {
  if (places.length === 0) return <Typography color="text.secondary">No places here yet.</Typography>;
  return (
    <List aria-label={label} disablePadding>
      {places.map((place) => (
        <ListItemButton key={place.id} component={RouterLink} to={propertyUrl(place.propertyId, place.id)} state={{ down: true }} divider sx={{ minHeight: 56, px: 1 }}>
          <ListItemAvatar>
            <Avatar variant="rounded" sx={{ bgcolor: 'action.hover', color: 'text.secondary' }}>
              <PlaceOutlinedIcon />
            </Avatar>
          </ListItemAvatar>
          <ListItemText
            primary={place.name}
            secondary={place.contents.places > 0 ? `${placesLabel(place.contents.places)} inside` : undefined}
            sx={{ overflowWrap: 'anywhere' }}
          />
          {archivedIds.has(place.id) && <Chip label="Archived" size="small" variant="outlined" />}
        </ListItemButton>
      ))}
    </List>
  );
}
