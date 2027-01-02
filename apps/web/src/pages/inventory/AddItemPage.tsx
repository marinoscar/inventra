import { useEffect, useState, type FormEvent, type MouseEvent, type ReactNode } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  Container,
  FormHelperText,
  Link,
  MenuItem,
  Paper,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import CheckIcon from '@mui/icons-material/Check';
import { CATEGORIES } from '@app/shared';
import { usePlatformHost } from '@marinoscar/platform-web/core';
import { Link as RouterLink, useLocation, useNavigate, useSearchParams } from 'react-router-dom';

import type { Place } from '../properties/api';
import { PlacePicker, type PlaceSelection } from '../properties/PlacePicker';
import { propertyUrl } from '../properties/tree';
import { leaveAdded } from './added';
import type { InventoryRow } from './api';
import { CategoryFields } from './CategoryFields';
import {
  amount,
  categoryOf,
  createItem,
  placeName,
  saveErrors,
  similarItems,
  toAttributes,
  undoItem,
  type FieldErrors,
  type ItemCreated,
  type ItemKind,
} from './itemApi';

const action = { minHeight: 44 } as const;
const card = { p: { xs: 2, sm: 3 }, borderRadius: 3 } as const;
const grid = (columns: number) => ({ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: `repeat(${columns}, 1fr)` } });
/** Type this much before asking whether it is already here, and wait this long after the last key. */
const SIMILAR_MIN = 3;
const SIMILAR_WAIT_MS = 300;

const summary = (row: InventoryRow) => {
  const total = amount(row.totalQuantity, row.unit);
  const [first, ...more] = row.places;
  if (!first) return `${total}, no place yet`;
  // The list's path starts with the property; the place alone says enough here.
  const placed = more.length ? `${total} in ${row.places.length} places` : `${total} in ${placeName(first.path.slice(1))}`;
  return row.unplacedQuantity > 0 ? `${placed}, and some with no place` : placed;
};

const listed = (words: string[]) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);

function CardTitle({ title, chip }: { title: string; chip?: ReactNode }) {
  return (
    <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
      <Typography variant="h6" component="h2">
        {title}
      </Typography>
      {chip}
    </Stack>
  );
}

/**
 * `/inventory/new`: add something by hand. Nothing here needs AI. With
 * `?place=`, it was opened from that place: it goes there, and back there.
 */
export function AddItemPage() {
  const { api } = usePlatformHost();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const atPlace = params.get('place');
  /** The page it was opened from, when that was inside the app. */
  const from = (useLocation().state as { from?: string } | null)?.from;

  const [kind, setKind] = useState<ItemKind>('stock');
  /** The person picked the kind, so the category no longer sets it. */
  const [kindPicked, setKindPicked] = useState(false);
  /** Words already typed elsewhere (a search that found nothing). */
  const [name, setName] = useState(() => (params.get('name') ?? '').slice(0, 200));
  const [categoryId, setCategoryId] = useState('');
  const [quantity, setQuantity] = useState('');
  const [place, setPlace] = useState<PlaceSelection | null>(() => (atPlace ? { propertyId: '', placeId: atPlace } : null));
  /** The place in the address, once the API has named it. */
  const [start, setStart] = useState<Place | null>(null);
  const [startMissing, setStartMissing] = useState(false);
  /** The person asked to choose another place. */
  const [changing, setChanging] = useState(false);
  const [attributes, setAttributes] = useState<Record<string, string>>({});
  const [bought, setBought] = useState('');
  const [expires, setExpires] = useState('');
  const [keepAtLeast, setKeepAtLeast] = useState('');

  const [similar, setSimilar] = useState<InventoryRow[]>([]);
  /** The name the person said is something else. */
  const [different, setDifferent] = useState<string | null>(null);
  /** The item this is more of; only ever set by the person. */
  const [joining, setJoining] = useState<InventoryRow | null>(null);

  const [errors, setErrors] = useState<FieldErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [added, setAdded] = useState<{ name: string; to: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const category = categoryOf(categoryId || null);
  const query = name.trim();

  useEffect(() => {
    setSimilar([]);
    if (joining || query.length < SIMILAR_MIN) return;
    let stale = false;
    const timer = setTimeout(() => {
      // A help, not a gate: if the search fails, adding still works.
      similarItems(api, query).then(
        (rows) => !stale && setSimilar(rows),
        () => {},
      );
    }, SIMILAR_WAIT_MS);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [api, query, joining]);

  useEffect(() => {
    if (!atPlace) return;
    let stale = false;
    api.get<Place>(`/places/${encodeURIComponent(atPlace)}`).then(
      (found) => {
        if (stale) return;
        setStart(found);
        setPlace((now) => (now?.placeId === atPlace ? { propertyId: found.propertyId, placeId: found.id } : now));
      },
      () => {
        if (stale) return;
        setStartMissing(true);
        setPlace((now) => (now?.placeId === atPlace ? null : now));
      },
    );
    return () => {
      stale = true;
    };
  }, [api, atPlace]);

  const startUrl = start ? propertyUrl(start.propertyId, start.id) : null;
  const cancelTo = startUrl ?? (atPlace ? '/properties' : '/inventory');
  /** Whether the place in the address is still where it goes, said in a line instead of a field. */
  const fixed = atPlace !== null && !changing && !startMissing && !errors.placeId && place?.placeId === atPlace;

  /** Back to where it was added, with what was added. */
  const goBack = async (made: ItemCreated, addedName: string, itemUrl: string) => {
    const placeId = place?.placeId ?? null;
    const id = placeId ?? atPlace!;
    // The thing is saved by now; naming the place is only for the way back.
    const where = start?.id === id ? start : await api.get<Place>(`/places/${encodeURIComponent(id)}`).catch(() => null);
    if (!where) {
      navigate(itemUrl);
      return;
    }
    leaveAdded({
      pageId: where.id,
      title: `Added ${addedName}`,
      detail: placeId ? `In ${where.name}.` : 'With no place.',
      undone: `${addedName} was taken out again.`,
      undo: () => undoItem(api, made),
    });
    const url = propertyUrl(where.propertyId, where.id);
    // Opened from that very page: step back to it, so Back does not return to the form.
    if (from === url) navigate(-1);
    else navigate(url, { replace: true });
  };

  const chooseCategory = (id: string) => {
    setCategoryId(id);
    setAttributes({});
    const next = categoryOf(id);
    if (next && !kindPicked) setKind(next.trackedAs);
  };

  const join = (row: InventoryRow) => {
    setJoining(row);
    setName(row.name);
    setCategoryId(row.category ?? '');
    setAttributes({});
    setKeepAtLeast('');
    setKind(row.kind);
    setErrors({});
  };

  const submit = async (another: boolean) => {
    if (saving) return;
    const stock = kind === 'stock';
    const missing: FieldErrors = {};
    if (!query) missing.name = 'Give it a name';
    if (!joining && !categoryId) missing.categoryId = 'Choose a category';
    if (stock && !(Number(quantity) > 0)) missing.quantity = 'Say how many, more than 0';
    setErrors(missing);
    setFailure(null);
    setAdded(null);
    if (Object.keys(missing).length) return;

    setSaving(true);
    try {
      const made = await createItem(api, {
        kind,
        ...(joining
          ? { productId: joining.productId }
          : {
              name: query,
              categoryId,
              attributes: toAttributes(categoryId, attributes),
              ...(stock && keepAtLeast ? { keepAtLeast: Number(keepAtLeast) } : {}),
            }),
        ...(stock ? { quantity: Number(quantity) } : {}),
        ...(place?.placeId ? { placeId: place.placeId } : {}),
        ...(bought ? { acquiredOn: bought } : {}),
        ...(stock && expires ? { expiresOn: expires } : {}),
      });
      const to = stock ? `/inventory/products/${made.productId}` : `/inventory/assets/${made.assetId}`;
      if (!another) {
        if (atPlace) await goBack(made, query, to);
        else navigate(to);
        return;
      }
      // The place, the category and the kind stay for the next one.
      setAdded({ name: query, to });
      setName('');
      setQuantity('');
      setAttributes({});
      setBought('');
      setExpires('');
      setKeepAtLeast('');
      setJoining(null);
      setDifferent(null);
    } catch (e) {
      const { fields, message } = saveErrors(e);
      setErrors(fields);
      // A field this form does not show must not be refused silently.
      const shown = /^(name|categoryId|quantity|placeId|acquiredOn|expiresOn|keepAtLeast|attributes\..+)$/;
      const hidden = Object.entries(fields).filter(([path]) => !shown.test(path));
      setFailure(message ?? (hidden.length ? hidden.map(([path, text]) => `${path}: ${text}`).join('. ') : null));
    }
    setSaving(false);
  };

  const onSubmit = (event: FormEvent) => {
    // The place picker's own dialog is a form too, and its submit bubbles here.
    if (event.target !== event.currentTarget) return;
    event.preventDefault();
    void submit(false);
  };

  const offered = different === query ? [] : similar;
  const asked = category?.attributes.filter((a) => !category.attributes.some((b) => b.unitKey === a.key)) ?? [];
  const textField = (field: string) => ({ error: Boolean(errors[field]), helperText: errors[field], fullWidth: true });

  return (
    <Container maxWidth="lg" sx={{ py: 3 }}>
      <form onSubmit={onSubmit} noValidate>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ justifyContent: 'space-between', mb: 3 }}>
          <Box>
            <Typography variant="h4" component="h1">
              Add an item
            </Typography>
            <Typography color="text.secondary">By hand. Works with AI off.</Typography>
          </Box>
          <Stack direction="row" spacing={1.5} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
            <Button
              variant="outlined"
              color="inherit"
              component={RouterLink}
              to={cancelTo}
              onClick={(event: MouseEvent) => {
                if (!from) return;
                event.preventDefault();
                navigate(-1);
              }}
              sx={action}
            >
              Cancel
            </Button>
            <Button variant="outlined" color="inherit" onClick={() => void submit(true)} disabled={saving} sx={action}>
              Add and add another
            </Button>
            <Button type="submit" variant="contained" startIcon={<CheckIcon />} disabled={saving} sx={action}>
              Add item
            </Button>
          </Stack>
        </Stack>

        <Stack spacing={2} sx={{ mb: failure || added ? 2 : 0 }}>
          {failure && <Alert severity="error">{failure}</Alert>}
          {added && (
            <Alert severity="success">
              Added {added.name}.{' '}
              <Link component={RouterLink} to={added.to}>
                Open it
              </Link>
            </Alert>
          )}
        </Stack>

        <Box
          sx={{ display: 'grid', gap: 3, alignItems: 'start', gridTemplateColumns: { xs: '1fr', md: 'minmax(0, 2fr) minmax(0, 1fr)' } }}
        >
          <Stack spacing={3}>
            <Paper variant="outlined" sx={card}>
              <CardTitle title="What is it?" />
              <Stack spacing={2}>
                <ToggleButtonGroup
                  exclusive
                  color="primary"
                  value={kind}
                  aria-label="How it is tracked"
                  onChange={(_, value: ItemKind | null) => {
                    if (!value) return;
                    setKind(value);
                    setKindPicked(true);
                  }}
                  sx={{ gap: 1.5, flexWrap: 'wrap', '& .MuiToggleButton-root': { ...action, px: 2.5, textTransform: 'none', border: 1, borderColor: 'divider', borderRadius: '999px !important' } }}
                >
                  <ToggleButton value="stock">Something I count</ToggleButton>
                  <ToggleButton value="asset">One thing I track</ToggleButton>
                </ToggleButtonGroup>
                <TextField
                  label="Name"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  disabled={Boolean(joining)}
                  autoFocus
                  {...textField('name')}
                  slotProps={{ htmlInput: { maxLength: 200 } }}
                />
                <Box sx={grid(kind === 'stock' ? 2 : 1)}>
                  <TextField
                    select
                    label="Category"
                    required={!joining}
                    value={categoryId}
                    onChange={(e) => chooseCategory(e.target.value)}
                    disabled={Boolean(joining)}
                    {...textField('categoryId')}
                  >
                    {CATEGORIES.map((c) => (
                      <MenuItem key={c.id} value={c.id}>
                        {c.label}
                      </MenuItem>
                    ))}
                  </TextField>
                  {kind === 'stock' && (
                    <TextField
                      label="How many"
                      type="number"
                      required
                      value={quantity}
                      onChange={(e) => setQuantity(e.target.value)}
                      {...textField('quantity')}
                      slotProps={{ htmlInput: { min: 0, step: 'any' } }}
                    />
                  )}
                </Box>
                <Box>
                  {startMissing && (
                    <Alert severity="warning" sx={{ mb: 2 }}>
                      That place could not be opened. Choose where it goes.
                    </Alert>
                  )}
                  {fixed ? (
                    <Stack direction="row" spacing={2} sx={{ alignItems: 'center', justifyContent: 'space-between', border: 1, borderColor: 'divider', borderRadius: 2, px: 2, py: 1 }}>
                      <Typography role="status" sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                        {start ? `Everything goes in ${start.name}` : 'Finding the place...'}
                      </Typography>
                      <Button color="inherit" onClick={() => setChanging(true)} sx={{ ...action, flexShrink: 0 }}>
                        Change
                      </Button>
                    </Stack>
                  ) : (
                    <PlacePicker label="Where" value={place} onChange={setPlace} autoFocus={changing} />
                  )}
                  {errors.placeId && <FormHelperText error>{errors.placeId}</FormHelperText>}
                </Box>
              </Stack>
            </Paper>

            <Paper variant="outlined" sx={card}>
              <CardTitle title="More details" chip={<Chip size="small" label="Optional" />} />
              <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                {joining
                  ? 'Its own details stay as they are.'
                  : !category
                    ? 'Choose a category to see its own fields.'
                    : asked.length
                      ? `These come from the category. ${category.label} asks for ${listed(asked.map((a) => a.label.toLowerCase()))}.`
                      : `${category.label} has no fields of its own.`}
              </Typography>
              <Box sx={{ ...grid(3), alignItems: 'start' }}>
                {category && !joining && (
                  <CategoryFields
                    category={category}
                    values={attributes}
                    errors={errors}
                    onChange={(key, value) => setAttributes((now) => ({ ...now, [key]: value }))}
                  />
                )}
                <TextField
                  label="Bought"
                  type="date"
                  value={bought}
                  onChange={(e) => setBought(e.target.value)}
                  {...textField('acquiredOn')}
                  slotProps={{ inputLabel: { shrink: true } }}
                />
                {kind === 'stock' && (
                  <TextField
                    label="Expires"
                    type="date"
                    value={expires}
                    onChange={(e) => setExpires(e.target.value)}
                    {...textField('expiresOn')}
                    slotProps={{ inputLabel: { shrink: true } }}
                  />
                )}
                {kind === 'stock' && !joining && (
                  <TextField
                    label="Keep at least"
                    type="number"
                    value={keepAtLeast}
                    onChange={(e) => setKeepAtLeast(e.target.value)}
                    {...textField('keepAtLeast')}
                    helperText={errors.keepAtLeast ?? 'Tells you when stock is low'}
                    slotProps={{ htmlInput: { min: 0, step: 'any' } }}
                  />
                )}
              </Box>
            </Paper>
          </Stack>

          {/* Above the form on a phone, so it is seen before saving. */}
          <Box sx={{ order: { xs: -1, md: 0 } }} aria-live="polite">
            {joining && (
              <Paper variant="outlined" sx={card}>
                <CardTitle title="Adding to this one" />
                <Typography sx={{ fontWeight: 600 }}>{joining.name}</Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                  {summary(joining)}
                </Typography>
                <Button
                  fullWidth
                  variant="outlined"
                  color="inherit"
                  sx={action}
                  onClick={() => {
                    setJoining(null);
                    setDifferent(joining.name.trim());
                  }}
                >
                  It is different
                </Button>
              </Paper>
            )}
            {!joining && offered.length > 0 && (
              <Paper variant="outlined" sx={card}>
                <CardTitle title="Already here?" chip={<Chip size="small" color="warning" label={`${offered.length} similar`} />} />
                <Stack spacing={2}>
                  {offered.slice(0, 3).map((row) => (
                    <Box key={row.productId}>
                      <Typography sx={{ fontWeight: 600 }}>{row.name}</Typography>
                      <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                        {summary(row)}
                      </Typography>
                      <Button
                        fullWidth
                        variant="contained"
                        sx={action}
                        onClick={() => join(row)}
                        aria-label={offered.length > 1 ? `Add to this one: ${row.name}` : undefined}
                      >
                        Add to this one
                      </Button>
                    </Box>
                  ))}
                  <Button fullWidth variant="outlined" color="inherit" sx={action} onClick={() => setDifferent(query)}>
                    It is different
                  </Button>
                </Stack>
              </Paper>
            )}
          </Box>
        </Box>
      </form>
    </Container>
  );
}
