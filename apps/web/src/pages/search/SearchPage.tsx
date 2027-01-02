import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent, type ReactNode } from 'react';
import { Alert, Box, Button, Chip, CircularProgress, Container, MenuItem, Paper, Stack, TablePagination, TextField, Typography } from '@mui/material';
import { alpha } from '@mui/material/styles';
import { visuallyHidden } from '@mui/utils';
import AddIcon from '@mui/icons-material/Add';
import ChatBubbleOutlineIcon from '@mui/icons-material/ChatBubbleOutlineOutlined';
import CloseIcon from '@mui/icons-material/Close';
import PhotoCameraOutlinedIcon from '@mui/icons-material/PhotoCameraOutlined';
import { CATEGORIES } from '@app/shared';
import { usePlatformHost } from '@marinoscar/platform-web/core';
import { Link as RouterLink, useLocation, useNavigate, useSearchParams } from 'react-router-dom';

import { lastPlaceId } from '../capture/usePlaces';
import { listProperties, type Place, type Property } from '../properties/api';
import { errorMessage } from '../properties/errors';
import { PhotoFind } from './PhotoFind';
import { ResultRow, softYellow, where, type Here } from './ResultRow';
import { imageOf, PAGE_FIELD, SearchField } from './SearchField';
import { aiNotice, search, type SearchList, type SearchResult } from './searchApi';

const ACTION = { minHeight: 44 } as const;
const CHIP = { height: { xs: 44, md: 36 }, borderRadius: 22 } as const;
/** A card on a wide screen; on a phone the mock has no frame round the results. */
const FRAMED = { p: { xs: 0, md: 3 }, borderRadius: 3, borderWidth: { xs: 0, md: 1 }, bgcolor: { xs: 'transparent', md: 'background.paper' } } as const;

const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** The words a fact was read from; a month keeps its capital. */
const said = ({ kind, text }: SearchList['understood'][number]) =>
  kind === 'date' ? text.toLowerCase().replace(/\bin (\w)/, (_, first: string) => `in ${first.toUpperCase()}`) : text;

/** "These fit your words, but were not bought in December." */
function misses(understood: SearchList['understood']): string {
  const not = understood.map((fact) => `${fact.kind === 'date' ? 'were not' : fact.kind === 'quantity' ? 'do not have' : 'are not'} ${said(fact)}`);
  return `These fit your words, but ${not.join(' and ')}.`;
}

function Section({ title, count, strong, framed = false, children }: { title: string; count?: number; strong?: boolean; framed?: boolean; children: ReactNode }) {
  return (
    <Paper variant="outlined" component="section" aria-label={title} sx={framed ? { p: { xs: 2, sm: 3 }, borderRadius: 3 } : FRAMED}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1, pb: 1.5, borderBottom: framed ? 0 : 1, borderColor: 'divider' }}>
        <Typography variant="h6" component="h2">
          {title}
        </Typography>
        {count !== undefined && <Chip size="small" label={count} aria-label={`${count} ${count === 1 ? 'item' : 'items'}`} sx={strong ? softYellow : undefined} />}
      </Box>
      {children}
    </Paper>
  );
}

/** Where this device last was, looked up only when it can order something. */
function useHere(needed: boolean, properties: Property[]): Here | null {
  const { api } = usePlatformHost();
  const [place, setPlace] = useState<Place | null>(null);
  useEffect(() => {
    const id = lastPlaceId();
    if (!needed || !id) return;
    let current = true;
    api
      .get<Place>(`/places/${encodeURIComponent(id)}`)
      .then((found) => current && setPlace(found))
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [api, needed]);
  const property = properties.find((each) => each.id === place?.propertyId);
  return place && property ? { id: place.id, path: [property.name, ...place.path] } : null;
}

/** ArrowDown and ArrowUp walk the results, starting from the field. */
function arrows(event: KeyboardEvent<HTMLElement>) {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  const field = document.getElementById(PAGE_FIELD);
  const rows = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[data-result]'));
  const at = rows.indexOf(event.target as HTMLElement);
  if (at < 0 && event.target !== field) return;
  const next = at + (event.key === 'ArrowDown' ? 1 : -1);
  const to = next < 0 ? field : rows[Math.min(next, rows.length - 1)];
  if (!to) return;
  event.preventDefault();
  to.focus();
}

/** Find a thing by its name, traits, meaning or picture. The address holds the words and the choices. */
export function SearchPage() {
  const { api, viewer } = usePlatformHost();
  const navigate = useNavigate();
  const location = useLocation();
  /** A picture chosen in the top bar comes with the address. */
  const handed = (location.state as { photo?: unknown } | null)?.photo;
  const [address, setAddress] = useSearchParams();
  const [list, setList] = useState<(SearchList & { query: string }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [properties, setProperties] = useState<Property[]>([]);
  const [photo, setPhoto] = useState<File | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const ai = viewer.isFeatureEnabled('ai');

  const q = address.get('q') ?? '';
  const category = address.get('category') ?? '';
  const propertyId = address.get('propertyId') ?? '';
  const query = address.toString();
  const asked = Boolean(q || category || propertyId);
  useEffect(() => setText(q), [q]);
  useEffect(() => {
    if (!(handed instanceof File)) return;
    setPhoto(handed);
    navigate({ pathname: location.pathname, search: location.search }, { replace: true, state: null });
  }, [handed, location.pathname, location.search, navigate]);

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
      .then((result) => {
        if (!current) return;
        setList({ ...result, query });
        if (!ai || !new URLSearchParams(query).get('q')) return;
        // The words are shown already; what AI adds replaces them when it comes.
        const more = new URLSearchParams(query);
        more.set('meaning', 'true');
        return search(api, more)
          .then((better) => current && setList({ ...better, query }))
          .catch(() => undefined);
      })
      .catch((e: unknown) => current && setError(errorMessage(e)));
    return () => {
      current = false;
    };
  }, [api, query, asked, ai, attempt]);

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

  const here = useHere(Boolean(found?.items.some((item) => item.places.length > 1)), properties);

  const take = (files: FileList | null | undefined) => {
    const file = imageOf(files);
    if (file) setPhoto(file);
    return Boolean(file);
  };
  const paste = (event: ClipboardEvent) => void (ai && take(event.clipboardData.files) && event.preventDefault());
  const drop = (event: DragEvent) => {
    event.preventDefault();
    if (ai) take(event.dataTransfer.files);
  };

  const choose = ai ? () => picker.current?.click() : undefined;
  const addByHand = q ? `/inventory/new?${new URLSearchParams({ name: q })}` : '/inventory/new';
  const ask = q ? `/?${new URLSearchParams({ q })}` : '/';
  const canAdd = viewer.hasPermission('inventory:write');
  const askButton = (
    <Button component={RouterLink} to={ask} variant="outlined" color="inherit" startIcon={<ChatBubbleOutlineIcon />} sx={ACTION}>
      Ask about it
    </Button>
  );
  const nothing = found?.total === 0;

  const group = (title: string, tier: SearchResult['tier'], total: number, strong: boolean, note?: string) => {
    const rows = found?.items.filter((result) => result.tier === tier) ?? [];
    if (rows.length === 0) return null;
    return (
      <Section title={title} count={total} strong={strong}>
        {note && (
          <Typography variant="body2" color="text.secondary" sx={{ py: 1.5, borderBottom: 1, borderColor: 'divider' }}>
            {note}
          </Typography>
        )}
        {rows.map((result) => (
          <ResultRow key={`${result.productId}:${result.assetId ?? ''}`} result={result} place={where(result, firstProperty, here)} strong={strong} />
        ))}
      </Section>
    );
  };

  const results = () => {
    if (!asked) return <Typography color="text.secondary">Type a name, a trait such as E26 or 8 W, a code, or a place. It finds with a typing mistake, and with AI off.</Typography>;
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
    if (nothing) {
      return (
        <Section title="Nothing matches" framed>
          <Typography color="text.secondary" sx={{ mb: 2 }}>
            Try fewer words, or add it.
          </Typography>
          <Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: 'wrap' }}>
            {viewer.hasPermission('capture:use') && (
              <Button component={RouterLink} to="/capture" variant="contained" startIcon={<PhotoCameraOutlinedIcon />} sx={ACTION}>
                Capture it
              </Button>
            )}
            {canAdd && (
              <Button component={RouterLink} to={addByHand} variant="outlined" startIcon={<AddIcon />} sx={ACTION}>
                Add by hand
              </Button>
            )}
            {askButton}
          </Stack>
        </Section>
      );
    }
    const onlyRelated = found.exactTotal === 0;
    return (
      <>
        {group('Best matches', 'exact', found.exactTotal, true)}
        {group(
          onlyRelated ? 'Related to your words' : 'Also related',
          'related',
          found.total - found.exactTotal,
          onlyRelated,
          found.meaning === 'used' && found.understood.length ? misses(found.understood) : undefined,
        )}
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
    <Container maxWidth="lg" sx={{ py: { xs: 2, md: 4 } }} onPaste={paste} onDrop={drop} onDragOver={(event) => event.preventDefault()} onKeyDown={arrows}>
      <Typography variant="h4" component="h1" sx={{ mb: 2 }}>
        Find
      </Typography>
      <input ref={picker} type="file" accept="image/*" hidden data-testid="search-photo" onChange={(event) => (take(event.target.files), (event.target.value = ''))} />
      <Box role="status" aria-live="polite" sx={visuallyHidden}>
        {found && !photo ? `${found.total} ${found.total === 1 ? 'result' : 'results'}` : ''}
      </Box>
      {photo ? (
        <PhotoFind file={photo} onClose={() => setPhoto(null)} />
      ) : (
        <>
          <Box sx={{ mb: 2 }}>
            <SearchField id={PAGE_FIELD} value={text} onChange={setText} onSubmit={() => change('q', text.trim())} onPicture={choose} autoFocus={!q} />
          </Box>
          {found && aiNotice(found.meaning) && (
            <Alert severity="info" sx={{ mb: 2 }}>
              {aiNotice(found.meaning)}
            </Alert>
          )}
          {found && (found.understood.length > 0 || found.wanted) && (
            <Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: 'wrap', mb: 3, alignItems: 'center' }} aria-label="Understood">
              <Typography variant="body2" color="text.secondary">
                Understood as
              </Typography>
              {found.wanted && <Chip label={found.wanted} sx={{ ...softYellow, ...CHIP }} />}
              {found.understood.map((fact) => (
                <Chip
                  key={fact.text}
                  label={sentence(said(fact))}
                  deleteIcon={<CloseIcon />}
                  onDelete={() => change('q', q.replace(fact.text, ' ').replace(/\s+/g, ' ').trim())}
                  onClick={() => change('q', q.replace(fact.text, ' ').replace(/\s+/g, ' ').trim())}
                  aria-label={`Remove ${sentence(said(fact))}`}
                  sx={{ ...softYellow, ...CHIP, '& .MuiChip-deleteIcon': { color: 'inherit', fontSize: 16 }, '&:hover': { bgcolor: (theme) => alpha(theme.palette.primary.main, 0.28) } }}
                />
              ))}
              {found.understood.length > 0 && (
                <Typography variant="body2" color="text.secondary">
                  Remove one to widen the search
                </Typography>
              )}
            </Stack>
          )}
          <Box sx={{ display: 'grid', gap: 3, gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 1fr) 340px' }, alignItems: 'start' }}>
            <Stack spacing={3}>{results()}</Stack>
            <Stack spacing={3}>
              {ai && (
                <>
                  <Paper variant="outlined" component="section" aria-label="Find by picture" sx={{ p: 3, borderRadius: 3, display: { xs: 'none', md: 'block' } }}>
                    <Typography variant="h6" component="h2" sx={{ mb: 1.5 }}>
                      Find by picture
                    </Typography>
                    <Button
                      onClick={choose}
                      color="inherit"
                      sx={{ flexDirection: 'column', width: '100%', p: 3, border: 1, borderStyle: 'dashed', borderColor: 'divider', borderRadius: 3 }}
                    >
                      <Box component="span" sx={{ ...softYellow, display: 'grid', p: 1.25, borderRadius: 2, mb: 1.5 }}>
                        <PhotoCameraOutlinedIcon />
                      </Box>
                      <Typography component="span" sx={{ fontWeight: 700 }}>
                        Drop or paste a picture
                      </Typography>
                      <Typography component="span" variant="body2" color="text.secondary">
                        A photo, or an image from a web page
                      </Typography>
                    </Button>
                  </Paper>
                  <Paper variant="outlined" sx={{ borderRadius: 3, display: { md: 'none' } }}>
                    <Button onClick={choose} color="inherit" sx={{ width: '100%', p: 2, gap: 2, justifyContent: 'flex-start', textAlign: 'left' }}>
                      <Box component="span" sx={{ ...softYellow, display: 'grid', p: 1.25, borderRadius: 2 }}>
                        <PhotoCameraOutlinedIcon />
                      </Box>
                      <Box component="span">
                        <Typography component="span" sx={{ display: 'block', fontWeight: 700 }}>
                          Have a picture of it?
                        </Typography>
                        <Typography component="span" variant="body2" color="text.secondary">
                          Take or choose a photo to find what looks like it.
                        </Typography>
                      </Box>
                    </Button>
                  </Paper>
                </>
              )}
              <Section title="Narrow it down" framed>
                <Stack spacing={2} sx={{ pt: 1 }}>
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
              </Section>
              {/* With nothing found, the same offers stand where the results would. */}
              {!nothing && (
                <Section title="Not here?" framed>
                  <Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: 'wrap' }}>
                    {canAdd && (
                      <Button component={RouterLink} to={addByHand} variant="outlined" color="inherit" startIcon={<AddIcon />} sx={ACTION}>
                        Add it
                      </Button>
                    )}
                    {askButton}
                  </Stack>
                </Section>
              )}
            </Stack>
          </Box>
        </>
      )}
    </Container>
  );
}
