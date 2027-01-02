import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, CircularProgress, IconButton, Link, Menu, MenuItem, Paper, Stack, Typography } from '@mui/material';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import MoreVertIcon from '@mui/icons-material/MoreVert';
import { usePlatformHost } from '@marinoscar/platform-web/core';
import { Link as RouterLink } from 'react-router-dom';

import { pickOrder } from '../inventory/actions/lots';
import { useStockActions, type StockAction } from '../inventory/actions/useStockActions';
import { listInventory, type InventoryRow } from '../inventory/api';
import { amount, getProduct } from '../inventory/itemApi';
import { AddedMessage } from './AddedMessage';
import type { Place } from './api';
import { errorMessage } from './errors';

type Choice = 'use' | 'add' | 'move' | 'fix' | 'moveThing' | 'dispose';

const STOCK: Array<[Choice, string]> = [
  ['use', 'Use'],
  ['add', 'Add'],
  ['move', 'Move'],
  ['fix', 'Fix count'],
];
const THING: Array<[Choice, string]> = [
  ['moveThing', 'Move'],
  ['dispose', 'Get rid of'],
];

const action = { minHeight: 44 } as const;

export interface PlaceContentsProps {
  place: Place;
  /** Nothing more goes into an archived place. */
  archived: boolean;
}

/** What is directly in one place, with the same actions as the item screens. */
export function PlaceContents({ place, archived }: PlaceContentsProps) {
  const { api, viewer } = usePlatformHost();
  const canWrite = viewer.hasPermission('inventory:write');
  const [rows, setRows] = useState<InventoryRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ anchor: HTMLElement; row: InventoryRow } | null>(null);
  const request = useRef(0);

  const load = useCallback(async () => {
    const mine = ++request.current;
    setError(null);
    try {
      const found: InventoryRow[] = [];
      let page = 1;
      let totalPages = 1;
      do {
        const result = await listInventory(api, new URLSearchParams({ placeId: place.id, page: String(page), pageSize: '100' }));
        found.push(...result.items);
        totalPages = result.totalPages;
        page += 1;
      } while (page <= totalPages);
      // The list also holds what is in places inside this one.
      if (mine === request.current) setRows(found.filter((row) => row.places.some((each) => each.id === place.id)));
    } catch (e) {
      if (mine === request.current) setError(errorMessage(e));
    }
  }, [api, place.id]);

  useEffect(() => {
    setRows(null);
    void load();
  }, [load]);

  const stock = useStockActions(() => void load());
  const here = { id: place.id, name: place.name };

  const choose = async (row: InventoryRow, choice: Choice) => {
    setMenu(null);
    setFailure(null);
    if (choice === 'moveThing' || choice === 'dispose') {
      stock.start({ type: choice, assetId: row.assetId!, name: row.name, from: here });
      return;
    }
    try {
      const product = await getProduct(api, row.productId);
      const lots = pickOrder(product.lots).filter((lot) => lot.place?.id === place.id);
      const next: StockAction =
        choice === 'add' ? { type: 'add', product, place: { propertyId: place.propertyId, placeId: place.id } } : { type: choice, product, lots };
      if (next.type !== 'add' && lots.length === 0) {
        setFailure(`${row.name} is no longer here.`);
        void load();
        return;
      }
      stock.start(next);
    } catch (e) {
      setFailure(errorMessage(e));
    }
  };

  return (
    <Paper variant="outlined" component="section" aria-label="Things here" sx={{ p: 2, borderRadius: 3 }}>
      <Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
        <Typography variant="h6" component="h2">
          Things here
        </Typography>
        {canWrite && rows && rows.length > 0 && (
          <Button variant="outlined" color="inherit" startIcon={<ArrowForwardIcon />} onClick={() => stock.start({ type: 'moveAll', from: here })} sx={action}>
            Move everything
          </Button>
        )}
      </Stack>
      {failure && (
        <Alert severity="error" sx={{ mt: 1 }} onClose={() => setFailure(null)}>
          {failure}
        </Alert>
      )}
      {error && (
        <Alert
          severity="error"
          sx={{ mt: 1 }}
          action={
            <Button color="inherit" onClick={() => void load()} sx={action}>
              Retry
            </Button>
          }
        >
          {error}
        </Alert>
      )}
      {!rows && !error && (
        <Box sx={{ display: 'grid', placeItems: 'center', py: 3 }}>
          <CircularProgress aria-label="Loading things" />
        </Box>
      )}
      {rows?.length === 0 && (
        <Typography color="text.secondary" sx={{ pt: 1 }}>
          Nothing is kept directly here.{canWrite && ' Add things, or move something here.'}
        </Typography>
      )}
      <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
        {rows?.map((row) => (
          <Stack
            component="li"
            key={`${row.productId}-${row.assetId}`}
            direction="row"
            spacing={2}
            sx={{ alignItems: 'center', py: 1, borderBottom: 1, borderColor: 'divider' }}
          >
            <Link
              component={RouterLink}
              to={row.assetId ? `/inventory/assets/${row.assetId}` : `/inventory/products/${row.productId}`}
              sx={{ flex: 1, minWidth: 0, minHeight: 44, display: 'flex', alignItems: 'center', fontWeight: 600, overflowWrap: 'anywhere' }}
            >
              {row.name}
            </Link>
            {!row.assetId && (
              <Typography sx={{ fontWeight: 700 }}>{amount(row.places.find((each) => each.id === place.id)!.quantity, row.unit)}</Typography>
            )}
            {canWrite && (
              <IconButton aria-label={`Actions for ${row.name}`} onClick={(e) => setMenu({ anchor: e.currentTarget, row })} sx={{ width: 44, height: 44 }}>
                <MoreVertIcon />
              </IconButton>
            )}
          </Stack>
        ))}
      </Box>
      <Menu anchorEl={menu?.anchor} open={menu !== null} onClose={() => setMenu(null)}>
        {menu &&
          (menu.row.assetId ? THING : STOCK)
            .filter(([choice]) => !(archived && choice === 'add'))
            .map(([choice, label]) => (
              <MenuItem key={choice} sx={action} onClick={() => void choose(menu.row, choice)}>
                {label}
              </MenuItem>
            ))}
      </Menu>
      {stock.element}
      <AddedMessage pageId={place.id} onUndone={() => void load()} />
    </Paper>
  );
}
