// `/capture/:id` for a photo of a room or a piece of storage: name it, say what
// it is in, tick what else is in view, and save (docs/images/mock/phone-add-place.png).
// The API decides every rule; nothing exists until the person saves.
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import ArrowBackIosNewIcon from '@mui/icons-material/ArrowBackIosNew';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import PhotoCameraOutlinedIcon from '@mui/icons-material/PhotoCameraOutlined';
import { Alert, Box, Button, Checkbox, Chip, IconButton, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { isPlatformApiError, usePlatformHost } from '@marinoscar/platform-web/core';
import { Link as RouterLink, useLocation, useNavigate } from 'react-router-dom';

import { Picture } from '../../pictures/Picture';
import { newKey } from '../inventory/movementApi';
import { DESCRIPTION_MAX_LENGTH, NAME_MAX_LENGTH, PLACE_KINDS, type PlaceKind } from '../properties/api';
import { errorMessage } from '../properties/errors';
import { ExtraDetailsFields, filledDetails } from '../properties/ExtraDetailsFields';
import { propertyUrl } from '../properties/tree';
import { acceptPlace, retryCapture, setCapturePurpose, type AcceptedPlace, type AcceptPlaceInput, type Capture } from './api';
import { count, failureText } from './display';
import { PhotoWithBoxes } from './PhotoWithBoxes';
import { rememberPlace, type Places } from './usePlaces';

const action = { minHeight: 44 } as const;
const big = { minHeight: 52, borderRadius: 3 } as const;

export interface PlaceReviewProps {
  capture: Capture;
  places: Places;
  phone: boolean;
  /** The capture as the server has it now. */
  onChange: (capture: Capture) => void;
}

/** "A Garage" that is already there. */
interface Existing {
  placeId: string;
  propertyName: string;
  path: string[];
}

const key = (propertyId: string, placeId: string | null) => `${propertyId}:${placeId ?? ''}`;

/** "Garage" reads as "garage" mid-sentence; "TV cabinet" keeps its capitals. */
const midSentence = (name: string) => (/^\p{Lu}(\p{Ll}|\s|$)/u.test(name) ? name.charAt(0).toLowerCase() + name.slice(1) : name);

export function PlaceReview({ capture, places, phone, onChange }: PlaceReviewProps) {
  const { api, viewer } = usePlatformHost();
  const navigate = useNavigate();
  const started = (useLocation().state as { propertyId?: string } | null)?.propertyId;
  const canSave = viewer.hasPermission('places:write');
  const seen = capture.placeSuggestion;

  const [name, setName] = useState<string | null>(null);
  const [kind, setKind] = useState<PlaceKind | null>(null);
  const [inside, setInside] = useState<string | null>(null);
  const [description, setDescription] = useState<string | null>(null);
  const [details, setDetails] = useState<Array<{ label: string; value: string }> | null>(null);
  const [editing, setEditing] = useState(false);
  const [unticked, setUnticked] = useState<ReadonlySet<number>>(new Set());
  const [selected, setSelected] = useState<string | null>(null);
  const [taken, setTaken] = useState<Existing | null>(null);
  const [saved, setSaved] = useState<AcceptedPlace | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const keys = useRef<{ of: string; key: string } | null>(null);

  // Until the person says otherwise, each field holds what was suggested.
  const named = name ?? seen?.names[0]?.name ?? '';
  const kinded = kind ?? seen?.kind ?? 'room';
  const described = description ?? seen?.description ?? '';
  const extra = details ?? seen?.extraDetails ?? [];
  const spots = seen?.storageSpots ?? [];
  const ticked = spots.filter((_, index) => !unticked.has(index));

  const options = places.properties.flatMap((property) => [
    { value: key(property.id, null), label: property.name, propertyId: property.id, placeId: null as string | null, path: [] as string[] },
    ...places.options
      .filter((option) => option.propertyId === property.id)
      .map((option) => ({ value: key(property.id, option.placeId), label: option.label, propertyId: property.id, placeId: option.placeId, path: option.path })),
  ]);
  // Where it was started; else what the server suggests; else the only property.
  const suggested =
    started && seen?.inside?.propertyId !== started && !capture.place
      ? key(started, null)
      : seen?.inside
        ? key(seen.inside.propertyId, seen.inside.parentId)
        : capture.place
          ? key(capture.place.propertyId, capture.place.id)
          : places.properties.length === 1
            ? key(places.properties[0]!.id, null)
            : '';
  const target = options.find((option) => option.value === (inside ?? suggested));

  // Known before saving when a suggested name is kept where it was suggested; else the API says on saving.
  const known = seen?.inside && target?.value === key(seen.inside.propertyId, seen.inside.parentId)
    ? seen.names.find((each) => each.name.toLowerCase() === named.trim().toLowerCase())?.existing
    : null;
  const existing: Existing | null = taken ?? (known ? { placeId: known.id, propertyName: known.propertyName, path: known.path } : null);
  /** The same name under the same place cannot be made twice; elsewhere in the property it can. */
  const elsewhere = existing && target && existing.path.slice(0, -1).join('/') !== target.path.join('/');

  // The save button rests at the foot of the screen: bring its refusal into view.
  const answer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (taken || failure) answer.current?.scrollIntoView?.({ block: 'center' });
  }, [taken, failure]);

  const send = async (input: AcceptPlaceInput) => {
    setBusy(true);
    setFailure(null);
    // The same change sent again keeps its key, so a lost answer adds nothing twice.
    const of = JSON.stringify(input);
    if (keys.current?.of !== of) keys.current = { of, key: newKey() };
    try {
      const done = await acceptPlace(api, capture.id, input, keys.current.key);
      keys.current = null;
      rememberPlace(done.accept.placeId);
      setSaved(done.accept);
      onChange(done.capture);
    } catch (e) {
      if (isPlatformApiError(e) && e.status < 500) keys.current = null;
      if (isPlatformApiError(e) && e.code === 'CAPTURE_PLACE_EXISTS') setTaken(e.details as Existing);
      else setFailure(errorMessage(e));
    }
    setBusy(false);
  };

  const spotsInput = ticked.map(({ name: spot, kind: as }) => ({ name: spot, kind: as }));
  const blocked = busy || !named.trim() || !target;
  const create = (createAnyway: boolean) => {
    if (blocked) return;
    void send({
      propertyId: target.propertyId,
      parentId: target.placeId,
      name: named.trim(),
      kind: kinded,
      description: described.trim() || null,
      extraDetails: filledDetails(extra),
      spots: spotsInput,
      ...(createAnyway ? { createAnyway: true } : {}),
    });
  };
  const addToExisting = () => existing && void send({ existingPlaceId: existing.placeId, spots: spotsInput });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    create(false);
  };

  const run = async (work: () => Promise<Capture>) => {
    setBusy(true);
    setFailure(null);
    try {
      onChange(await work());
    } catch (e) {
      setFailure(errorMessage(e));
    }
    setBusy(false);
  };

  const [first, ...others] = capture.photos;
  const alt = capture.photos.length > 1 ? `Photo 1 of ${capture.photos.length}` : 'Your photo';

  const header = (title: string) => (
    <Stack direction="row" sx={{ alignItems: 'center', gap: 0.5, mb: { xs: 2, sm: 3 } }}>
      {phone && (
        <IconButton aria-label="Back" onClick={() => navigate('/properties')} sx={{ width: 44, height: 44, ml: -1 }}>
          <ArrowBackIosNewIcon fontSize="small" />
        </IconButton>
      )}
      <Typography variant="h4" component="h1" sx={{ overflowWrap: 'anywhere', minWidth: 0, fontSize: { xs: '1.35rem', sm: '2.125rem' } }}>
        {title}
      </Typography>
    </Stack>
  );

  const photos = (boxes: boolean): ReactNode =>
    first && (
      <Box sx={{ minWidth: 0 }}>
        <PhotoWithBoxes
          photo={first}
          alt={alt}
          selectedId={selected}
          onSelect={(id) => setSelected((now) => (now === id ? null : id))}
          proposals={
            boxes
              ? spots.map((spot, index) => ({ id: String(index), position: index + 1, name: spot.name, box: spot.box, status: 'ready' as const }))
              : []
          }
        />
        {others.length > 0 && (
          <Box sx={{ display: 'flex', gap: 1, overflowX: 'auto', pt: 1.5 }}>
            {others.map((each, index) => (
              <Picture key={each.id} picture={each.picture} alt={`Photo ${index + 2} of ${capture.photos.length}`} use="list" retry={false} sx={{ width: 56, flex: 'none' }} />
            ))}
          </Box>
        )}
      </Box>
    );

  // ---------------------------------------------------------------- Saved

  if (capture.status === 'done') {
    const placeId = saved?.placeId ?? capture.placeId;
    const place = capture.place;
    const placeName = place?.path.at(-1) ?? 'The place';
    const added = saved?.spots.filter((spot) => spot.created).length ?? 0;
    return (
      <>
        {header(saved?.createdPlace === false ? `Photo added to ${placeName}` : `${placeName} is saved`)}
        <Stack spacing={2}>
          {place && (
            <Typography color="text.secondary" role="status">
              {[place.propertyName, ...place.path].join(', ')}.{added > 0 ? ` ${count(added, 'place', 'places')} added inside.` : ''}
            </Typography>
          )}
          <Stack direction="row" useFlexGap sx={{ gap: 1.5, flexWrap: 'wrap' }}>
            {placeId && (
              <Button variant="contained" component={RouterLink} to={`/capture?place=${placeId}`} startIcon={<PhotoCameraOutlinedIcon />} sx={action}>
                Photograph what is in it
              </Button>
            )}
            {place && (
              <Button variant="outlined" color="inherit" component={RouterLink} to={propertyUrl(place.propertyId, place.id)} sx={action}>
                Open {placeName}
              </Button>
            )}
          </Stack>
          {photos(false)}
        </Stack>
      </>
    );
  }

  // ---------------------------------------------------------------- Review

  const failed = capture.status === 'failed';
  const more = ticked.length;
  const saveLabel = !named.trim() ? 'Save place' : `Save ${midSentence(named.trim())}${more ? ` and ${more} more` : ''}`;
  const retake = `/capture?purpose=place${capture.placeId ? `&place=${capture.placeId}` : ''}`;

  const buttons = (
    <Box
      sx={{
        display: 'flex',
        gap: 1.5,
        mt: 2,
        ...(phone && {
          position: 'sticky',
          bottom: 'calc(56px + env(safe-area-inset-bottom, 0px))',
          zIndex: 3,
          bgcolor: 'background.default',
          py: 1.5,
        }),
      }}
    >
      <Button
        variant="outlined"
        color="inherit"
        component={RouterLink}
        to={retake}
        state={started ? { propertyId: started } : undefined}
        startIcon={<PhotoCameraOutlinedIcon />}
        sx={{ ...big, px: { xs: 2, sm: 3 }, flex: 'none' }}
      >
        Retake
      </Button>
      {canSave && (
        <Button type="submit" variant="contained" disabled={blocked} sx={{ ...big, px: 1, flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
          {saveLabel}
        </Button>
      )}
    </Box>
  );

  return (
    <>
      {header('New place')}
      {failed && (
        <Alert
          severity={capture.failureCode === 'AI_DISABLED' ? 'info' : 'error'}
          sx={{ mb: 2 }}
          action={
            capture.failureCode !== 'AI_DISABLED' && (
              <Button color="inherit" disabled={busy} onClick={() => void run(() => retryCapture(api, capture.id))} sx={action}>
                Retry
              </Button>
            )
          }
        >
          {capture.failureCode === 'AI_DISABLED' ? 'AI is off.' : failureText(capture.failureCode)} Your photo is kept. Type the name.
        </Alert>
      )}
      {!failed && !seen && (
        <Alert severity="info" sx={{ mb: 2 }}>
          No place was recognised in this photo. Type the name.
        </Alert>
      )}
      {!canSave && (
        <Alert severity="info" sx={{ mb: 2 }}>
          You can look at this, but not add places.
        </Alert>
      )}
      <Box
        component="form"
        onSubmit={submit}
        noValidate
        sx={{ display: { xs: 'flex', md: 'grid' }, flexDirection: 'column', gap: { xs: 2, md: 3 }, alignItems: { md: 'start' }, gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)' }}
      >
        {photos(true)}
        {/* `display: contents` on a phone, so the sticky bar can rest at the screen's foot over the whole form. */}
        <Box sx={{ minWidth: 0, display: { xs: 'contents', md: 'block' } }}>
          <Stack spacing={2} sx={{ minWidth: 0 }}>
            <TextField
              label="Name"
              value={named}
              onChange={(event) => {
                setName(event.target.value);
                setTaken(null);
              }}
              autoComplete="off"
              fullWidth
              required
              slotProps={{ htmlInput: { maxLength: NAME_MAX_LENGTH }, inputLabel: { shrink: true } }}
            />
            <Box role="status" ref={answer} sx={{ scrollMarginTop: 80, '&:empty': { mt: '0 !important' } }}>
              {existing && canSave && (
                <Alert severity="warning">
                  <Typography sx={{ mb: 1 }}>
                    You have a {existing.path.at(-1)}. Add this photo to it?
                  </Typography>
                  <Typography variant="body2" sx={{ mb: 1 }}>
                    {[existing.propertyName, ...existing.path].join(', ')}
                  </Typography>
                  <Stack direction="row" useFlexGap sx={{ gap: 1.5, flexWrap: 'wrap' }}>
                    <Button variant="outlined" color="inherit" disabled={busy} onClick={addToExisting} sx={action}>
                      Add to {existing.path.at(-1)}
                    </Button>
                    {elsewhere && (
                      <Button color="inherit" disabled={blocked} onClick={() => create(true)} sx={action}>
                        Create another here
                      </Button>
                    )}
                  </Stack>
                </Alert>
              )}
              {failure && <Alert severity="error">{failure}</Alert>}
            </Box>
            {seen && seen.names.length > 1 && (
              <Stack direction="row" useFlexGap role="group" aria-label="Other names" sx={{ gap: 1, flexWrap: 'wrap' }}>
                {seen.names
                  .filter((each) => each.name !== named)
                  .map((each) => (
                    <Chip
                      key={each.name}
                      label={each.name}
                      onClick={() => {
                        setName(each.name);
                        setTaken(null);
                      }}
                      sx={{ height: 44, borderRadius: 22, px: 1, fontWeight: 600, maxWidth: '100%' }}
                    />
                  ))}
              </Stack>
            )}
            <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)' }}>
              <TextField select label="Kind" value={kinded} onChange={(event) => setKind(event.target.value as PlaceKind)} fullWidth>
                {Object.entries(PLACE_KINDS).map(([value, label]) => (
                  <MenuItem key={value} value={value} sx={action}>
                    {label}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                select
                label="Inside"
                value={target?.value ?? ''}
                onChange={(event) => {
                  setInside(event.target.value);
                  setTaken(null);
                }}
                fullWidth
                required
              >
                {options.map((option) => (
                  <MenuItem key={option.value} value={option.value} sx={{ ...action, whiteSpace: 'normal' }}>
                    {option.label}
                  </MenuItem>
                ))}
              </TextField>
            </Box>
            {places.error && (
              <Alert
                severity="error"
                action={
                  <Button color="inherit" onClick={() => void places.load()} sx={action}>
                    Retry
                  </Button>
                }
              >
                The places did not load. {places.error}
              </Alert>
            )}
            {places.loaded && places.properties.length === 0 && (
              <Alert
                severity="warning"
                action={
                  <Button color="inherit" component={RouterLink} to="/properties" sx={action}>
                    Properties
                  </Button>
                }
              >
                Add a property first; a place goes inside one.
              </Alert>
            )}
            {editing ? (
              <>
                <TextField
                  label="Description"
                  value={described}
                  onChange={(event) => setDescription(event.target.value)}
                  multiline
                  minRows={2}
                  fullWidth
                  slotProps={{ htmlInput: { maxLength: DESCRIPTION_MAX_LENGTH } }}
                />
                <ExtraDetailsFields rows={extra} onChange={setDetails} />
              </>
            ) : (
              <Stack direction="row" sx={{ alignItems: 'flex-start', gap: 1 }}>
                <Box sx={{ flex: 1, minWidth: 0, color: 'text.secondary', overflowWrap: 'anywhere' }}>
                  {described && <Typography>{described}</Typography>}
                  {extra.map((detail) => (
                    <Typography key={detail.label} variant="body2">
                      {detail.label}: {detail.value}
                    </Typography>
                  ))}
                  {!described && extra.length === 0 && <Typography>No description.</Typography>}
                </Box>
                <IconButton aria-label="Edit description and details" onClick={() => setEditing(true)} sx={{ width: 44, height: 44 }}>
                  <EditOutlinedIcon fontSize="small" />
                </IconButton>
              </Stack>
            )}
            {spots.length > 0 && (
              <Box component="section" aria-labelledby="spots">
                <Typography id="spots" variant="h6" component="h2" sx={{ mb: 1 }}>
                  Also add what is in it
                </Typography>
                <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
                  {spots.map((spot, index) => (
                    <Box component="li" key={spot.name} sx={{ borderTop: 1, borderColor: 'divider' }}>
                      <Box
                        component="label"
                        sx={{ display: 'flex', alignItems: 'center', gap: 2, py: 1.25, minHeight: 64, cursor: 'pointer', bgcolor: selected === String(index) ? 'action.selected' : undefined }}
                      >
                        <Box
                          component="span"
                          aria-hidden
                          sx={{ width: 32, height: 32, flex: 'none', borderRadius: '50%', display: 'grid', placeItems: 'center', bgcolor: '#ffd02e', color: '#211a00', fontWeight: 800 }}
                        >
                          {index + 1}
                        </Box>
                        <Box component="span" sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
                          <Typography component="span" sx={{ display: 'block', fontWeight: 700 }}>
                            {spot.name}
                          </Typography>
                          <Typography component="span" variant="body2" color="text.secondary" sx={{ display: 'block' }}>
                            {PLACE_KINDS[spot.kind]}
                          </Typography>
                        </Box>
                        <Checkbox
                          checked={!unticked.has(index)}
                          onChange={(event) => {
                            const next = new Set(unticked);
                            if (event.target.checked) next.delete(index);
                            else next.add(index);
                            setUnticked(next);
                          }}
                          slotProps={{ input: { 'aria-label': `Also add ${spot.name}` } }}
                          sx={{ width: 44, height: 44 }}
                        />
                      </Box>
                    </Box>
                  ))}
                </Box>
              </Box>
            )}
            {!failed && (
              <Button color="inherit" disabled={busy} onClick={() => void run(() => setCapturePurpose(api, capture.id, 'items'))} sx={{ ...action, alignSelf: 'flex-start', color: 'text.secondary' }}>
                Not a place? Find the things in it
              </Button>
            )}
          </Stack>
          {buttons}
        </Box>
      </Box>
    </>
  );
}
