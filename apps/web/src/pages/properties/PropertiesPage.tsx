import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Container,
  FormControlLabel,
  Link,
  Paper,
  Stack,
  Switch,
  Typography,
  useMediaQuery,
} from '@mui/material';
import { useTheme } from '@mui/material/styles';
import AddIcon from '@mui/icons-material/Add';
import PrintOutlinedIcon from '@mui/icons-material/PrintOutlined';
import PhotoCameraOutlinedIcon from '@mui/icons-material/PhotoCameraOutlined';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import { usePlatformHost } from '@marinoscar/platform-web/core';
import { Link as RouterLink, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';

import { ADD_THINGS_ROOM, AddThings, useAddWays, useBottomBar } from './AddThings';
import * as client from './api';
import { PROPERTY_KINDS, type Place, type Property } from './api';
import { ConfirmDialog } from './ConfirmDialog';
import { errorMessage } from './errors';
import { MovePlaceDialog } from './MovePlaceDialog';
import { PlaceContents } from './PlaceContents';
import { PlaceDetail, PlaceTools, type PlaceActions } from './PlaceDetail';
import { PlaceEvidence } from './PlaceEvidence';
import { PlaceDialog } from './PlaceDialog';
import { PlaceChips, PlaceList } from './PlaceList';
import { PlaceTree } from './PlaceTree';
import { PropertyDialog } from './PropertyDialog';
import { childrenOf, isArchived, labelsUrl, lineage, placeIndex, placesLabel, propertyUrl } from './tree';

type DialogState =
  | { type: 'addProperty' }
  | { type: 'editProperty'; property: Property }
  | { type: 'archiveProperty'; property: Property }
  | { type: 'addPlace'; propertyId: string; parent: Place | null }
  | { type: 'rename' | 'move' | 'archive' | 'delete' | 'replaceLabel'; place: Place };

type PlacesState = { propertyId: string; items?: Place[]; error?: string };

const action = { minHeight: 44 } as const;

function Loading() {
  return (
    <Box sx={{ display: 'grid', placeItems: 'center', py: 8 }}>
      <CircularProgress aria-label="Loading" />
    </Box>
  );
}

function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <Alert
      severity="error"
      action={
        <Button color="inherit" onClick={onRetry} sx={action}>
          Retry
        </Button>
      }
    >
      {message}
    </Alert>
  );
}

function Missing({ what, to }: { what: string; to: string }) {
  return (
    <Alert severity="warning">
      This {what} is not here. It may have been deleted.{' '}
      <Link component={RouterLink} to={to}>
        Go back
      </Link>
    </Alert>
  );
}

/**
 * Properties and the places inside them. The address says what is open:
 * `/properties/:propertyId/places/:placeId`. Wide screens show the tree beside
 * the selected place; a phone shows one level at a time.
 */
export function PropertiesPage() {
  const { api, viewer } = usePlatformHost();
  const canWrite = viewer.hasPermission('places:write');
  // A place from a photo needs the camera's permissions as well.
  const canPhotograph = canWrite && viewer.hasPermission('capture:use') && viewer.hasPermission('inventory:write');
  const { propertyId, placeId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const theme = useTheme();
  const isPhone = useMediaQuery(theme.breakpoints.down('md'));
  const ways = useAddWays();
  const bottomBar = useBottomBar();

  const [properties, setProperties] = useState<Property[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [placesState, setPlacesState] = useState<PlacesState | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  /** The place whose label was just replaced: its new one still has to be printed. */
  const [relabelled, setRelabelled] = useState<Place | null>(null);

  const loadProperties = useCallback(async () => {
    setLoadError(null);
    try {
      const [active, archived] = await Promise.all([client.listProperties(api), client.listProperties(api, true)]);
      setProperties([...active, ...archived]);
    } catch (e) {
      setLoadError(errorMessage(e));
    }
  }, [api]);

  // The property on screen. A reload that finishes late, for one already left, must not replace its places.
  const openRef = useRef<string | undefined>(undefined);

  // The whole tree, archived places included: a link to an archived place must still open.
  const loadPlaces = useCallback(
    async (id: string) => {
      if (openRef.current !== id) return;
      setPlacesState((current) => (current?.propertyId === id ? { ...current, error: undefined } : { propertyId: id }));
      try {
        const items = await client.listPlaces(api, id, true);
        setPlacesState((current) => (current?.propertyId === id ? { propertyId: id, items } : current));
      } catch (e) {
        setPlacesState((current) => (current?.propertyId === id ? { propertyId: id, error: errorMessage(e) } : current));
      }
    },
    [api],
  );

  useEffect(() => {
    void loadProperties();
  }, [loadProperties]);

  const property = properties?.find((item) => item.id === propertyId);
  const openId = property?.id;

  // `?add=property` and `?add=place` open that dialog, once: the first steps lead here.
  const [query] = useSearchParams();
  const asked = useRef(query.get('add'));
  useEffect(() => {
    if (!asked.current || !properties || !canWrite) return;
    const id = openId ?? properties.find((item) => item.archivedAt === null)?.id;
    if (asked.current === 'property') setDialog({ type: 'addProperty' });
    else if (asked.current === 'place' && id) setDialog({ type: 'addPlace', propertyId: id, parent: null });
    asked.current = null;
  }, [properties, openId, canWrite]);

  useEffect(() => {
    openRef.current = openId;
    setActionError(null);
    setRelabelled(null);
    if (openId) void loadPlaces(openId);
  }, [openId, loadPlaces]);

  const reload = async (id: string | undefined = openId) => {
    await Promise.all([loadProperties(), id ? loadPlaces(id) : Promise.resolve()]);
  };

  const page = (children: ReactNode) => (
    <Container maxWidth="lg" sx={{ pt: { xs: 2, sm: 4 }, px: { xs: 0, sm: 2 }, pb: { xs: 2, sm: 4 }, ...(bottomBar && ways.any ? ADD_THINGS_ROOM : {}) }}>
      <Stack spacing={2}>{children}</Stack>
    </Container>
  );

  const heading = (
    <Typography variant="h4" component="h1">
      Properties
    </Typography>
  );

  if (loadError && !properties) return page(<>{heading}<LoadError message={loadError} onRetry={() => void loadProperties()} /></>);
  if (!properties) return page(<>{heading}<Loading /></>);

  const active = properties.filter((item) => item.archivedAt === null);
  if (!propertyId && active.length > 0) return <Navigate to={propertyUrl(active[0]!.id)} replace />;

  const hasArchivedProperty = properties.length > active.length;
  const tabs = properties.filter((item) => item.archivedAt === null || showArchived || item.id === propertyId);

  const items = placesState && placesState.propertyId === openId ? placesState.items : undefined;
  const all = items ?? [];
  const index = placeIndex(all);
  const place = placeId ? index.get(placeId) : undefined;
  const archivedIds = new Set(all.filter((item) => isArchived(index, item.id)).map((item) => item.id));
  // Archived places show when asked for, and on the way to the one that is open.
  const openChain = new Set(placeId ? lineage(index, placeId).map((item) => item.id) : []);
  const shown = all.filter((item) => showArchived || !archivedIds.has(item.id) || openChain.has(item.id));

  const closeAndReload = async (id?: string) => {
    setDialog(null);
    await reload(id);
  };

  const restore = async (run: () => Promise<unknown>) => {
    setActionError(null);
    try {
      await run();
      await reload();
    } catch (e) {
      setActionError(errorMessage(e));
    }
  };

  const placeActions: PlaceActions = {
    addInside: (target) => setDialog({ type: 'addPlace', propertyId: target.propertyId, parent: target }),
    rename: (target) => setDialog({ type: 'rename', place: target }),
    move: (target) => setDialog({ type: 'move', place: target }),
    archive: (target) => setDialog({ type: 'archive', place: target }),
    restore: (target) => void restore(() => client.restorePlace(api, target.id)),
    remove: (target) => setDialog({ type: 'delete', place: target }),
    replaceLabel: (target) => setDialog({ type: 'replaceLabel', place: target }),
  };

  const addProperty = canWrite && (
    <Button variant="outlined" startIcon={<AddIcon />} onClick={() => setDialog({ type: 'addProperty' })} sx={{ ...action, borderRadius: 6 }}>
      Add property
    </Button>
  );

  const archivedSwitch = (hasArchivedProperty || all.some((item) => item.archivedAt !== null) || showArchived) && (
    <FormControlLabel control={<Switch checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />} label="Show archived" sx={{ minHeight: 44 }} />
  );

  const dialogs = (
    <>
      {dialog?.type === 'addProperty' && (
        <PropertyDialog
          onClose={() => setDialog(null)}
          onSubmit={async (input) => {
            const created = await client.createProperty(api, input);
            setDialog(null);
            await loadProperties();
            navigate(propertyUrl(created.id));
          }}
        />
      )}
      {dialog?.type === 'editProperty' && (
        <PropertyDialog
          property={dialog.property}
          onClose={() => setDialog(null)}
          onSubmit={async (input) => {
            await client.updateProperty(api, dialog.property.id, input);
            await closeAndReload();
          }}
        />
      )}
      {dialog?.type === 'archiveProperty' && (
        <ConfirmDialog
          title={`Archive ${dialog.property.name}?`}
          text="It is hidden, with its places, until you restore it."
          confirmLabel="Archive"
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            await client.archiveProperty(api, dialog.property.id);
            await closeAndReload();
          }}
        />
      )}
      {dialog?.type === 'addPlace' && (
        <PlaceDialog
          title={dialog.parent ? `Add a place inside ${dialog.parent.name}` : 'Add place'}
          submitLabel="Add place"
          initial={{ kind: dialog.parent ? 'shelf' : 'room' }}
          onClose={() => setDialog(null)}
          onSubmit={async ({ name, kind }) => {
            await client.createPlace(api, { propertyId: dialog.propertyId, parentId: dialog.parent?.id ?? null, name, kind });
            await closeAndReload();
          }}
        />
      )}
      {dialog?.type === 'rename' && (
        <PlaceDialog
          title={`Edit ${dialog.place.name}`}
          submitLabel="Save"
          withDetails
          initial={{ name: dialog.place.name, kind: dialog.place.kind, description: dialog.place.description, extraDetails: dialog.place.extraDetails }}
          onClose={() => setDialog(null)}
          onSubmit={async ({ name, kind, description, extraDetails }) => {
            await client.updatePlace(api, dialog.place.id, { name, kind, description, extraDetails });
            await closeAndReload();
          }}
        />
      )}
      {dialog?.type === 'move' && (
        <MovePlaceDialog
          place={dialog.place}
          onClose={() => setDialog(null)}
          onSubmit={async (target) => {
            await client.movePlace(api, dialog.place.id, { parentId: target.placeId, propertyId: target.propertyId });
            setDialog(null);
            await reload(target.propertyId);
            navigate(propertyUrl(target.propertyId, dialog.place.id), { replace: true });
          }}
        />
      )}
      {dialog?.type === 'archive' && (
        <ConfirmDialog
          title={`Archive ${dialog.place.name}?`}
          text="It is hidden, with everything inside it, until you restore it."
          confirmLabel="Archive"
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            await client.archivePlace(api, dialog.place.id);
            await closeAndReload();
          }}
        />
      )}
      {dialog?.type === 'replaceLabel' && (
        <ConfirmDialog
          title={`Replace the label for ${dialog.place.name}?`}
          text="A new code is made and the printed label stops working. Print the new one and stick it on."
          confirmLabel="Replace label"
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            await client.replaceLabel(api, dialog.place.id);
            setRelabelled(dialog.place);
            await closeAndReload();
          }}
        />
      )}
      {dialog?.type === 'delete' && (
        <ConfirmDialog
          title={`Delete ${dialog.place.name}?`}
          text="Only an empty place can be deleted. This cannot be undone."
          confirmLabel="Delete"
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            await client.deletePlace(api, dialog.place.id);
            setDialog(null);
            navigate(propertyUrl(dialog.place.propertyId, dialog.place.parentId), { replace: true });
            await reload();
          }}
        />
      )}
    </>
  );

  if (!propertyId) {
    return page(
      <>
        {heading}
        <Paper variant="outlined" sx={{ p: 3, borderRadius: 3 }}>
          <Stack spacing={2} sx={{ alignItems: 'flex-start' }}>
            <Typography>
              {canWrite
                ? 'Add your first property, such as a house or a cabin. Then add the rooms, shelves and boxes inside it.'
                : 'No properties yet. Someone who can edit this household can add one.'}
            </Typography>
            {addProperty}
          </Stack>
        </Paper>
        {hasArchivedProperty && (
          <>
            {archivedSwitch}
            {showArchived && (
              <Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: 'wrap' }} component="nav" aria-label="Properties">
                {tabs.map((item) => (
                  <Button key={item.id} component={RouterLink} to={propertyUrl(item.id)} variant="outlined" sx={{ ...action, borderRadius: 6 }}>
                    {item.name} (archived)
                  </Button>
                ))}
              </Stack>
            )}
          </>
        )}
        {dialogs}
      </>,
    );
  }

  if (!property) return page(<>{heading}<Missing what="property" to="/properties" />{dialogs}</>);

  const propertyArchived = property.archivedAt !== null;
  // The property's own button, while no place is open: its top place, or a choice of them.
  const topPlaces = !placeId && !propertyArchived ? childrenOf(all, null).filter((item) => item.archivedAt === null) : [];
  const adds = ways.any && topPlaces.length > 0;
  // One yellow action on the screen: "Add things", the property's or the open place's.
  const addsHere = ways.any && place !== undefined && !propertyArchived && !archivedIds.has(place.id);
  const tools = (of: Place) => ({
    place: of,
    archived: propertyArchived || archivedIds.has(of.id),
    canWrite,
    canPhotograph,
    actions: placeActions,
  });
  const detail = place && (
    <PlaceDetail {...tools(place)} property={property} ancestors={lineage(index, place.id).slice(0, -1)} headingLevel={isPhone ? 1 : 2} />
  );
  const contents = place && viewer.hasPermission('inventory:read') && (
    <>
      <PlaceContents key={place.id} place={place} archived={propertyArchived || archivedIds.has(place.id)} />
      <PlaceEvidence
        key={`files-${place.id}`}
        place={place}
        archived={propertyArchived || archivedIds.has(place.id)}
        onChanged={() => reload()}
      />
    </>
  );

  const propertyHeader = (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2, alignItems: 'flex-start', justifyContent: 'space-between' }}>
      <Box sx={{ minWidth: 0 }}>
        <Typography variant="h4" component="h1" sx={{ overflowWrap: 'anywhere' }}>
          {property.name}
        </Typography>
        <Typography color="text.secondary">
          {PROPERTY_KINDS[property.kind]}.{isPhone ? '' : ` ${placesLabel(property.placeCount)}.`}
        </Typography>
      </Box>
      {/* The property's actions. Printing needs reading only; the rest needs places:write. */}
      <Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: 'wrap' }} role="group" aria-label="Property actions">
        {canWrite && (
          <Button variant="outlined" sx={action} onClick={() => setDialog({ type: 'editProperty', property })}>
            Edit property
          </Button>
        )}
        {canWrite &&
          (propertyArchived ? (
            <Button variant="outlined" sx={action} onClick={() => void restore(() => client.restoreProperty(api, property.id))}>
              Restore property
            </Button>
          ) : (
            <Button variant="outlined" sx={action} onClick={() => setDialog({ type: 'archiveProperty', property })}>
              Archive property
            </Button>
          ))}
        {all.length > 0 && (
          <Button variant="outlined" startIcon={<PrintOutlinedIcon />} component={RouterLink} to={labelsUrl(property.id, place?.id)} sx={action}>
            Print place labels
          </Button>
        )}
        {canPhotograph && !propertyArchived && (
          <Button
            variant="outlined"
            startIcon={<PhotoCameraOutlinedIcon />}
            component={RouterLink}
            to="/capture?purpose=place"
            state={{ propertyId: property.id }}
            sx={action}
          >
            Add a place from a photo
          </Button>
        )}
        {canWrite && !propertyArchived && (
          <Button
            variant={adds || addsHere ? 'outlined' : 'contained'}
            startIcon={<AddIcon />}
            sx={action}
            onClick={() => setDialog({ type: 'addPlace', propertyId: property.id, parent: null })}
          >
            Add place
          </Button>
        )}
        {adds && <AddThings key={property.id} targets={topPlaces} name={property.name} />}
      </Stack>
    </Box>
  );

  const propertyTabs = (
    <Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: 'wrap', alignItems: 'center' }}>
      <Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: 'wrap' }} component="nav" aria-label="Properties">
        {tabs.map((item) => (
          <Button
            key={item.id}
            component={RouterLink}
            to={propertyUrl(item.id)}
            variant="outlined"
            color={item.id === property.id ? 'primary' : 'inherit'}
            aria-current={item.id === property.id ? 'page' : undefined}
            sx={{
              ...action,
              borderRadius: 6,
              overflowWrap: 'anywhere',
              borderColor: item.id === property.id ? 'primary.main' : 'divider',
              bgcolor: item.id === property.id ? 'action.selected' : undefined,
            }}
          >
            {item.name}
            {item.archivedAt ? ' (archived)' : ''}
          </Button>
        ))}
      </Stack>
      {addProperty}
      {archivedSwitch}
    </Stack>
  );

  const banners = (
    <>
      {loadError && <LoadError message={loadError} onRetry={() => void reload()} />}
      {actionError && (
        <Alert severity="error" onClose={() => setActionError(null)}>
          {actionError}
        </Alert>
      )}
      {propertyArchived && <Alert severity="info">This property is archived.</Alert>}
      {relabelled && (
        <Alert severity="success" onClose={() => setRelabelled(null)}>
          {relabelled.name} has a new label and the old one no longer works.{' '}
          <Link component={RouterLink} to={labelsUrl(relabelled.propertyId, relabelled.id, true)}>
            Print it
          </Link>
        </Alert>
      )}
    </>
  );

  let body: ReactNode;
  if (placesState?.propertyId === property.id && placesState.error) {
    body = <LoadError message={placesState.error} onRetry={() => void loadPlaces(property.id)} />;
  } else if (!items) {
    body = <Loading />;
  } else if (isPhone) {
    const children = childrenOf(shown, place?.id ?? null);
    body =
      placeId && !place ? (
        <Missing what="place" to={propertyUrl(property.id)} />
      ) : place ? (
        // A place's own things come first; what can be done to the place follows them.
        <>
          {detail}
          {children.length > 0 && <PlaceChips label="Places inside" places={children} archivedIds={archivedIds} />}
          {contents}
          <Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: 'wrap' }}>
            <Button variant="outlined" component={RouterLink} to={labelsUrl(property.id, place.id)} sx={action}>
              Print labels
            </Button>
          </Stack>
          <PlaceTools {...tools(place)} />
        </>
      ) : (
        <Paper variant="outlined" sx={{ p: 2, borderRadius: 3 }}>
          <Typography variant="h6" component="h2" gutterBottom>
            Places
          </Typography>
          <PlaceList label="Places" places={children} archivedIds={archivedIds} />
        </Paper>
      );
  } else {
    body = (
      <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(240px, 340px) minmax(0, 1fr)', gap: 2, alignItems: 'start' }}>
        <Paper variant="outlined" sx={{ p: 1.5, borderRadius: 3, minWidth: 0 }}>
          <Typography variant="h6" component="h2" sx={{ px: 1, pb: 1 }}>
            Places
          </Typography>
          <PlaceTree
            key={property.id}
            property={property}
            places={shown}
            selectedId={place?.id ?? null}
            onSelect={(id) => navigate(propertyUrl(property.id, id))}
          />
        </Paper>
        <Stack spacing={2} sx={{ minWidth: 0 }}>
          {placeId && !place ? (
            <Missing what="place" to={propertyUrl(property.id)} />
          ) : place ? (
            <>
              {detail}
              {contents}
            </>
          ) : (
            <Paper variant="outlined" sx={{ p: 2, borderRadius: 3 }}>
              <Typography color="text.secondary">
                {shown.length > 0
                  ? 'Choose a place to see what is inside.'
                  : canWrite
                    ? 'No places yet. Add a room first, then shelves and boxes inside it.'
                    : 'No places yet.'}
              </Typography>
            </Paper>
          )}
        </Stack>
      </Box>
    );
  }

  // On a phone an open place is a screen of its own, with Back to where it sits.
  if (isPhone && placeId) {
    const parent = place?.parentId ? index.get(place.parentId) : undefined;
    const up = propertyUrl(property.id, parent?.id);
    const cameDown = (location.state as { down?: boolean } | null)?.down === true;
    return page(
      <>
        <Box>
          <Button startIcon={<ArrowBackIcon />} sx={action} onClick={() => (cameDown ? navigate(-1) : navigate(up, { replace: true }))}>
            Back to {parent?.name ?? property.name}
          </Button>
        </Box>
        {banners}
        {body}
        {dialogs}
      </>,
    );
  }

  return page(
    <>
      {propertyHeader}
      {propertyTabs}
      {banners}
      {isPhone && (
        <Box>
          <Typography variant="h3" component="p">
            {property.placeCount}
          </Typography>
          <Typography color="text.secondary">{property.placeCount === 1 ? 'place' : 'places'}</Typography>
        </Box>
      )}
      {body}
      {dialogs}
    </>,
  );
}
