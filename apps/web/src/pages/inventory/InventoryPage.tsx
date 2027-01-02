import PlaceOutlinedIcon from '@mui/icons-material/PlaceOutlined';
import { countWaiting } from '../putaway/api';
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { Alert, Box, Button, Chip, CircularProgress, Container, InputAdornment, MenuItem, Paper, Stack, TablePagination, TextField, Typography } from '@mui/material';
import { alpha } from '@mui/material/styles';
import AddIcon from '@mui/icons-material/Add';
import CheckIcon from '@mui/icons-material/Check';
import CategoryOutlinedIcon from '@mui/icons-material/CategoryOutlined';
import Inventory2OutlinedIcon from '@mui/icons-material/Inventory2Outlined';
import SearchIcon from '@mui/icons-material/Search';
import { APP_SLUG, CATEGORIES } from '@app/shared';
import { usePlatformHost } from '@marinoscar/platform-web/core';
import type { DataTableColumn, DataTableSortState } from '@marinoscar/platform-web/datatable/headless';
import { DataTable } from '@marinoscar/platform-web/datatable/ui';
import { Link as RouterLink, useNavigate, useSearchParams } from 'react-router-dom';

import { Picture } from '../../pictures/Picture';
import { PictureGrid } from '../../pictures/PictureGrid';
import { listProperties, type Property } from '../properties/api';
import { errorMessage } from '../properties/errors';
import { listInventory, type InventoryList, type InventoryRow } from './api';
import { listSellers } from './purchaseApi';
import { CaptureButton } from './CaptureButton';
import { ToReviewLink } from '../review/ToReviewLink';

const PAGE_SIZES = [20, 50, 100];
const SEARCH_DEBOUNCE_MS = 300;
/** Below this width of the table itself, "Last confirmed" folds under the row. */
const ALL_COLUMNS_FROM_PX = 900;
/** The address parameters that narrow the list; the same names the API takes. */
/** "6 things to put away", and nothing when there are none. */
function ToPutAway() {
  const { api } = usePlatformHost();
  const [total, setTotal] = useState(0);
  useEffect(() => {
    let current = true;
    void countWaiting(api).then((found) => current && setTotal(found));
    return () => {
      current = false;
    };
  }, [api]);
  if (!total) return null;
  return (
    <Button variant="outlined" color="inherit" startIcon={<PlaceOutlinedIcon />} component={RouterLink} to="/put-away" sx={{ minHeight: 44, alignSelf: 'flex-start' }}>
      {total === 1 ? '1 thing to put away' : `${total} things to put away`}
    </Button>
  );
}

const FILTERS = ['q', 'kind', 'category', 'propertyId', 'placeId', 'noPlace', 'low', 'expiringWithinDays', 'seller', 'returnable', 'archived'] as const;

/** List or Pictures, remembered on this device. */
const VIEW_KEY = `${APP_SLUG}.inventory.view`;
type View = 'list' | 'pictures';

function useView(): [View, (view: View) => void] {
  const [view, setView] = useState<View>(() => {
    try {
      return localStorage.getItem(VIEW_KEY) === 'pictures' ? 'pictures' : 'list';
    } catch {
      return 'list';
    }
  });
  const choose = (next: View) => {
    setView(next);
    try {
      localStorage.setItem(VIEW_KEY, next);
    } catch {
      // Storage is blocked: the choice holds until the page is left.
    }
  };
  return [view, choose];
}

const rowKey = (row: InventoryRow) => `${row.productId}:${row.assetId ?? ''}`;
const itemUrl = (row: InventoryRow) => (row.assetId ? `/inventory/assets/${row.assetId}` : `/inventory/products/${row.productId}`);
const count = (n: number, one: string, many: string) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

/** Today as `YYYY-MM-DD` where the person is. */
function today(): string {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

function shortDate(value: string): string {
  const date = new Date(value);
  const year = date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric';
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year });
}

/** "Utility room, drawer 2"; the property is named only when it is not the first one. */
function where(row: InventoryRow, firstProperty: string | undefined): string {
  const [first, ...others] = row.places.map(({ path }) => (path[0] === firstProperty ? path.slice(1) : path).join(', '));
  if (first === undefined) return '';
  const placed = others.length > 0 ? `${first} and ${count(others.length, 'other place', 'other places')}` : first;
  return row.unplacedQuantity > 0 ? `${placed}, and some with no place` : placed;
}

function Name({ row }: { row: InventoryRow }) {
  const category = CATEGORIES.find((each) => each.id === row.category)?.label;
  const Icon = row.kind === 'asset' ? CategoryOutlinedIcon : Inventory2OutlinedIcon;
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, minWidth: 0, height: '100%', lineHeight: 1.43, whiteSpace: 'normal' }}>
      {/* A compact row is lower than the picture: it shrinks with the row. */}
      <Picture
        picture={row.picture}
        alt={row.name}
        use="list"
        categoryId={row.category}
        icon={row.category ? undefined : <Icon fontSize="small" aria-hidden />}
        sx={{ maxHeight: '100%' }}
      />
      <Box sx={{ minWidth: 0 }}>
        <Box
          component={RouterLink}
          to={itemUrl(row)}
          sx={{ display: 'flex', alignItems: 'center', minHeight: category ? 24 : 44, color: 'text.primary', fontWeight: 700, textDecoration: 'none', overflowWrap: 'anywhere' }}
        >
          {row.name}
        </Box>
        {category && (
          <Typography variant="body2" color="text.secondary" noWrap>
            {category}
          </Typography>
        )}
      </Box>
    </Box>
  );
}

function Quantity({ row }: { row: InventoryRow }) {
  const expired = row.nextExpiry !== null && row.nextExpiry < today();
  return (
    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
      <span>{row.unit === 'each' ? row.totalQuantity : `${row.totalQuantity} ${row.unit}`}</span>
      {row.low && <Chip size="small" color="warning" variant="outlined" label="Low" />}
      {expired && <Chip size="small" color="error" variant="outlined" label="Expired" />}
    </Box>
  );
}

function columns(firstProperty: string | undefined): DataTableColumn<InventoryRow>[] {
  return [
    { id: 'name', label: 'Item', priority: 'primary', sortable: true, hideable: false, flex: 2, minWidth: 180, value: (row) => row.name, render: (row) => <Name row={row} /> },
    { id: 'kind', label: 'Kind', priority: 'secondary', sortable: true, width: 80, value: (row) => (row.kind === 'asset' ? 'Asset' : 'Stock') },
    {
      id: 'where',
      label: 'Where',
      priority: 'secondary',
      flex: 2,
      minWidth: 140,
      value: (row) => where(row, firstProperty),
      render: (row) =>
        row.places.length > 0 ? (
          // Wraps rather than cuts: "and some with no place" must stay readable.
          <Box component="span" sx={{ display: 'flex', alignItems: 'center', height: '100%', whiteSpace: 'normal', lineHeight: 1.43 }}>
            {where(row, firstProperty)}
          </Box>
        ) : row.totalQuantity > 0 ? (
          <Box component="span" sx={{ color: 'warning.main' }}>
            No place yet
          </Box>
        ) : (
          'None on hand'
        ),
    },
    { id: 'quantity', label: 'Quantity', priority: 'secondary', sortable: true, width: 150, value: (row) => row.totalQuantity, render: (row) => <Quantity row={row} /> },
    {
      id: 'lastConfirmed',
      label: 'Last confirmed',
      priority: 'detail',
      sortable: true,
      width: 140,
      value: (row) => (row.lastConfirmedAt ? shortDate(row.lastConfirmedAt) : 'Not confirmed'),
    },
  ];
}

/** A card's second line: one place by name, several by their number. */
function cardPlace(row: InventoryRow, firstProperty: string | undefined) {
  if (row.places.length === 0) {
    if (row.totalQuantity === 0) return 'None on hand';
    return (
      <Box component="span" sx={{ color: 'warning.main' }}>
        No place yet
      </Box>
    );
  }
  return row.places.length > 1 && row.unplacedQuantity === 0 ? `${row.places.length} places` : where(row, firstProperty);
}

function FilterChip({ label, selected, onClick }: { label: string; selected: boolean; onClick: () => void }) {
  return (
    <Chip
      label={label}
      onClick={onClick}
      aria-pressed={selected}
      variant="outlined"
      sx={(theme) => ({
        height: 44,
        borderRadius: 22,
        px: 0.5,
        fontWeight: 600,
        ...(selected && { borderColor: 'primary.main', color: 'primary.main', bgcolor: alpha(theme.palette.primary.main, 0.16) }),
      })}
    />
  );
}

/** The search box. Typing reaches the address after a pause; Back puts the old words back. */
function Search({ value, onSearch }: { value: string; onSearch: (q: string) => void }) {
  const navigate = useNavigate();
  const [text, setText] = useState(value);
  const sent = useRef(value);
  useEffect(() => {
    // Only a change from outside (Back, Clear filters) replaces what is being typed.
    if (value !== sent.current) setText(value);
    sent.current = value;
  }, [value]);
  useEffect(() => {
    if (text.trim() === sent.current) return;
    const timer = setTimeout(() => {
      sent.current = text.trim();
      onSearch(text.trim());
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text, onSearch]);
  return (
    <TextField
      type="search"
      label="Search"
      value={text}
      onChange={(event) => setText(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && text.trim()) navigate(`/search?${new URLSearchParams({ q: text.trim() })}`);
      }}
      helperText="Names, traits, codes and places. Press Enter for best matches."
      fullWidth
      slotProps={{
        htmlInput: { maxLength: 200 },
        input: {
          startAdornment: (
            <InputAdornment position="start">
              <SearchIcon />
            </InputAdornment>
          ),
        },
      }}
    />
  );
}

/**
 * Everything the household has. The address holds the search, the filters, the
 * sort and the page, so a reload and Back show the same list.
 */
export function InventoryPage() {
  const { api, viewer } = usePlatformHost();
  const canWrite = viewer.hasPermission('inventory:write');
  const navigate = useNavigate();
  const [address, setAddress] = useSearchParams();
  const [view, setView] = useView();

  const [list, setList] = useState<(InventoryList & { query: string }) | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [everything, setEverything] = useState<number | null>(null);
  const [properties, setProperties] = useState<Property[]>([]);
  const [sellers, setSellers] = useState<string[]>([]);

  const page = Math.max(1, Math.floor(Number(address.get('page'))) || 1);
  const pageSize = PAGE_SIZES.includes(Number(address.get('pageSize'))) ? Number(address.get('pageSize')) : PAGE_SIZES[0]!;
  const sortText = address.get('sort');
  const sort: DataTableSortState | null = sortText
    ? { field: sortText.replace(/^-/, ''), direction: sortText.startsWith('-') ? 'desc' : 'asc' }
    : null;
  const filtered = FILTERS.some((name) => address.has(name));

  // What the API is asked: the address, and nothing it does not know.
  const query = useMemo(() => {
    const params = new URLSearchParams();
    for (const name of [...FILTERS, 'sort'] as const) {
      const value = address.get(name);
      if (value) params.set(name, value);
    }
    // A return date ends at the person's midnight, not the server's.
    if (params.has('returnable')) params.set('timeZone', Intl.DateTimeFormat().resolvedOptions().timeZone);
    if (page > 1) params.set('page', String(page));
    if (pageSize !== PAGE_SIZES[0]) params.set('pageSize', String(pageSize));
    return params.toString();
  }, [address, page, pageSize]);

  /** A new filter or sort starts again at the first page. */
  const change = useCallback(
    (changes: Record<string, string | null>, { replace = false } = {}) => {
      setAddress(
        (current) => {
          const next = new URLSearchParams(current);
          next.delete('page');
          for (const [name, value] of Object.entries(changes)) {
            if (value) next.set(name, value);
            else next.delete(name);
          }
          return next;
        },
        { replace },
      );
    },
    [setAddress],
  );
  const search = useCallback((q: string) => change({ q }, { replace: true }), [change]);
  const clearFilters = () => change(Object.fromEntries(FILTERS.map((name) => [name, null])));

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError(null);
    listInventory(api, new URLSearchParams(query))
      .then((result) => {
        if (!current) return;
        // A page that no longer exists (the list shrank, an old link): show the last one.
        if (result.items.length === 0 && result.total > 0) {
          change({ page: result.totalPages > 1 ? String(result.totalPages) : null }, { replace: true });
          return;
        }
        setList({ ...result, query });
        setLoading(false);
      })
      .catch((e: unknown) => {
        if (!current) return;
        setError(errorMessage(e));
        setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [api, query, attempt, change]);

  // For the line under the title and the property chips. The list works without them.
  useEffect(() => {
    let current = true;
    listInventory(api, new URLSearchParams({ pageSize: '1' }))
      .then((result) => current && setEverything(result.total))
      .catch(() => undefined);
    listProperties(api)
      .then((result) => current && setProperties(result))
      .catch(() => undefined);
    listSellers(api)
      .then((result) => current && setSellers(result.items.map((each) => each.name)))
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [api, attempt]);

  const firstProperty = properties[0]?.name;
  const tableColumns = useMemo(() => columns(firstProperty), [firstProperty]);

  /** The name is a link; a press anywhere else on its row or card opens the same item. */
  const openRow = (event: MouseEvent) => {
    const target = event.target as HTMLElement;
    if (target.closest('a, button, input, label') || window.getSelection()?.toString()) return;
    const element = target.closest('[data-row-id], .MuiDataGrid-row[data-id]');
    const id = element?.getAttribute('data-row-id') ?? element?.getAttribute('data-id');
    const row = list?.items.find((each) => rowKey(each) === id);
    if (row) navigate(itemUrl(row));
  };

  const addByHand = canWrite && (
    <Button component={RouterLink} to="/inventory/new" variant="outlined" startIcon={<AddIcon />} sx={{ minHeight: 44 }}>
      Add by hand
    </Button>
  );

  const kind = address.get('kind');
  const propertyId = address.get('propertyId');
  const noPlace = address.get('noPlace') === 'true';
  const archived = address.get('archived') === 'true';
  const narrowed = ['kind', 'category', 'propertyId', 'placeId', 'noPlace', 'low', 'expiringWithinDays', 'seller', 'returnable', 'archived'].some((name) => address.has(name));
  const category = address.get('category');
  const days = address.get('expiringWithinDays');
  // Filters no chip above offers, set by a link: shown so that they can be taken off.
  const others = [
    category && { name: 'category', label: `Category: ${CATEGORIES.find((each) => each.id === category)?.label ?? category}` },
    address.has('placeId') && { name: 'placeId', label: 'In one place' },
    address.get('low') === 'true' && { name: 'low', label: 'Low' },
    days && { name: 'expiringWithinDays', label: `Expiring within ${count(Number(days), 'day', 'days')}` },
  ].filter((each): each is { name: string; label: string } => Boolean(each));

  // Empty is only said about the list for this address, never about the one before it.
  const empty = !error && !loading && list?.query === query && list.total === 0;
  const nothingYet = empty && !filtered;
  const noMatch = empty && filtered;

  // With everything archived the list looks empty and has no chips: offer the way back.
  const [hasArchived, setHasArchived] = useState(false);
  useEffect(() => {
    if (!nothingYet) return;
    let current = true;
    listInventory(api, new URLSearchParams({ archived: 'true', pageSize: '1' }))
      .then((result) => current && setHasArchived(result.total > 0))
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [api, nothingYet, attempt]);

  const body = () => {
    if (error) {
      return (
        <Alert
          severity="error"
          action={
            <Button color="inherit" onClick={() => setAttempt((n) => n + 1)} sx={{ minHeight: 44 }}>
              Retry
            </Button>
          }
        >
          The inventory did not load. {error}
        </Alert>
      );
    }
    if (!list) {
      return (
        <Box sx={{ display: 'grid', placeItems: 'center', py: 8 }}>
          <CircularProgress aria-label="Loading" />
        </Box>
      );
    }
    if (noMatch) {
      return (
        <Paper variant="outlined" sx={{ p: 4, textAlign: 'center' }}>
          <Stack spacing={2} sx={{ alignItems: 'center' }}>
            <Typography>No match</Typography>
            <Button variant="outlined" onClick={clearFilters} sx={{ minHeight: 44 }}>
              Clear filters
            </Button>
          </Stack>
        </Paper>
      );
    }
    if (view === 'pictures') {
      return (
        <Box aria-busy={loading}>
          <PictureGrid
            label="Inventory"
            cards={list.items.map((row) => ({
              id: rowKey(row),
              href: itemUrl(row),
              title: row.name,
              subtitle: cardPlace(row, firstProperty),
              side: <Quantity row={row} />,
              picture: row.picture,
              categoryId: row.category,
            }))}
          />
          {list.total > PAGE_SIZES[0]! && (
            <TablePagination
              component="div"
              page={page - 1}
              count={list.total}
              rowsPerPage={pageSize}
              rowsPerPageOptions={PAGE_SIZES}
              onPageChange={(_, next) => change({ page: next > 0 ? String(next + 1) : null })}
              onRowsPerPageChange={(event) => change({ pageSize: Number(event.target.value) === PAGE_SIZES[0] ? null : event.target.value })}
            />
          )}
        </Box>
      );
    }
    return (
      <Box onClick={openRow} sx={{ '& .MuiDataGrid-row, & [data-row-id]': { cursor: 'pointer' } }}>
        <DataTable<InventoryRow>
          ariaLabel="Inventory"
          columns={tableColumns}
          rows={list.items}
          rowId={rowKey}
          loading={loading}
          density="comfortable"
          tabletBreakpoint={ALL_COLUMNS_FROM_PX}
          disableExport
          sort={{ sort, onSortChange: (next) => change({ sort: next ? `${next.direction === 'desc' ? '-' : ''}${next.field}` : null }) }}
          pagination={{
            page: page - 1,
            pageSize,
            total: list.total,
            pageSizeOptions: PAGE_SIZES,
            onPaginationChange: (next) => {
              if (next.page === page - 1 && next.pageSize === pageSize) return;
              change({
                page: next.pageSize === pageSize && next.page > 0 ? String(next.page + 1) : null,
                pageSize: next.pageSize === PAGE_SIZES[0] ? null : String(next.pageSize),
              });
            },
          }}
        />
      </Box>
    );
  };

  return (
    <Container maxWidth="xl" sx={{ py: { xs: 2, sm: 4 }, px: { xs: 0, sm: 2 } }}>
      <Stack spacing={2}>
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2, alignItems: 'center', justifyContent: 'space-between' }}>
          <Box>
            <Typography variant="h4" component="h1">
              Inventory
            </Typography>
            {everything !== null && (
              <Typography color="text.secondary">
                {count(everything, 'thing', 'things')}
                {properties.length > 0 && ` in ${count(properties.length, 'property', 'properties')}`}
              </Typography>
            )}
          </Box>
          {!nothingYet && (
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.25 }}>
              <Box role="group" aria-label="Show as" sx={{ display: 'flex', gap: 1.25 }}>
                {(['list', 'pictures'] as const).map((each) => (
                  <Button
                    key={each}
                    variant="outlined"
                    color="inherit"
                    aria-pressed={view === each}
                    startIcon={view === each ? <CheckIcon /> : undefined}
                    onClick={() => setView(each)}
                    sx={{ minHeight: 44 }}
                  >
                    {each === 'list' ? 'List' : 'Pictures'}
                  </Button>
                ))}
              </Box>
              <ToReviewLink />
              <Button component={RouterLink} to="/inventory/complete" color="inherit" sx={{ minHeight: 44 }}>
                Complete my items
              </Button>
              {addByHand}
              <CaptureButton />
            </Box>
          )}
        </Box>

        {nothingYet ? (
          <Paper variant="outlined" sx={{ p: 4, textAlign: 'center' }}>
            <Stack spacing={2} sx={{ alignItems: 'center' }}>
              <Typography>Nothing here yet. Add your first item.</Typography>
              <CaptureButton inline />
              <ToReviewLink />
              {addByHand}
              {hasArchived && (
                <Button onClick={() => change({ archived: 'true' })} sx={{ minHeight: 44 }}>
                  See archived items
                </Button>
              )}
            </Stack>
          </Paper>
        ) : (
          <>
            <Search value={address.get('q') ?? ''} onSearch={search} />
            <ToPutAway />
            <Box role="group" aria-label="Filters" sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
              <FilterChip
                label="Everything"
                selected={!narrowed}
                onClick={() => change(Object.fromEntries(FILTERS.filter((name) => name !== 'q').map((name) => [name, null])))}
              />
              <FilterChip label="Assets" selected={kind === 'asset'} onClick={() => change({ kind: kind === 'asset' ? null : 'asset' })} />
              <FilterChip label="Stock" selected={kind === 'stock'} onClick={() => change({ kind: kind === 'stock' ? null : 'stock' })} />
              <FilterChip label="No place yet" selected={noPlace} onClick={() => change({ noPlace: noPlace ? null : 'true', propertyId: null, placeId: null })} />
              {properties.map((property) => (
                <FilterChip
                  key={property.id}
                  label={property.name}
                  selected={propertyId === property.id}
                  onClick={() => change({ propertyId: propertyId === property.id ? null : property.id, placeId: null, noPlace: null })}
                />
              ))}
              {(sellers.length > 0 || address.has('returnable')) && (
                <FilterChip label="Can be returned" selected={address.get('returnable') === 'true'} onClick={() => change({ returnable: address.get('returnable') === 'true' ? null : 'true' })} />
              )}
              {sellers.length > 0 && (
                <TextField select size="small" label="Seller" value={address.get('seller') ?? ''} onChange={(event) => change({ seller: event.target.value || null })} sx={{ minWidth: 160, '& .MuiInputBase-root': { minHeight: 44 } }}>
                  <MenuItem value="">Any seller</MenuItem>
                  {sellers.map((name) => (
                    <MenuItem key={name} value={name}>
                      {name}
                    </MenuItem>
                  ))}
                </TextField>
              )}
              <FilterChip label="Archived" selected={archived} onClick={() => change({ archived: archived ? null : 'true' })} />
              {others.map((other) => (
                <Chip key={other.name} label={other.label} onDelete={() => change({ [other.name]: null })} sx={{ height: 44, borderRadius: 22 }} />
              ))}
            </Box>
            {body()}
          </>
        )}
      </Stack>
    </Container>
  );
}
