// The thing an answer is about: how many, where, and the commands on it. The
// buttons are the API's own commands, never text sent to the model.
import { useCallback, useEffect, useState } from 'react';
import { Box, Button, Paper, Typography } from '@mui/material';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import RemoveIcon from '@mui/icons-material/Remove';
import { usePlatformHost } from '@marinoscar/platform-web/core';
import { Link as RouterLink } from 'react-router-dom';

import { Picture } from '../../pictures/Picture';
import { useStockActions } from '../inventory/actions/useStockActions';
import { amount, dateLabel, getAsset, getProduct, placeName, type Asset, type ProductDetail } from '../inventory/itemApi';
import { newKey, postMovement, undoRefusal } from '../inventory/movementApi';
import { notThisOne } from '../search/searchApi';
import { DoneRow, panel } from './Done';

const ACTION = { minHeight: 44 } as const;

export function ItemAnswerCard({ productId, assetId, onChanged }: { productId?: string; assetId?: string; onChanged: () => void }) {
  const { api, viewer } = usePlatformHost();
  const [data, setData] = useState<{ product: ProductDetail; asset: Asset | null } | null>(null);
  const [used, setUsed] = useState<{ id: string; title: string } | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const asset = assetId ? await getAsset(api, assetId) : null;
      const product = await getProduct(api, asset?.productId ?? productId!);
      setData({ product, asset });
    } catch {
      // The sources below still link to the record.
    }
  }, [api, productId, assetId]);
  useEffect(() => {
    void load();
  }, [load]);

  const changed = () => {
    void load();
    onChanged();
  };
  const actions = useStockActions(changed);
  if (!data) return null;

  const { product, asset } = data;
  const name = asset?.name ?? product.name;
  const lots = product.lots.filter((lot) => lot.quantity > 0);
  const place = asset ? asset.place : lots[0]?.place;
  const counted = asset ? asset.lastConfirmedAt : lots[0]?.lastConfirmedAt;
  const total = asset ? 1 : product.totalQuantity;
  const write = viewer.hasPermission('inventory:write');
  const acting = { id: product.id, name: product.name, unit: product.unit, categoryId: product.categoryId, totalQuantity: product.totalQuantity };

  const useOne = async () => {
    // Several places to take it from: the person says which.
    if (lots.length > 1) return actions.start({ type: 'use', product: acting, lots });
    setBusy(true);
    setSaid(null);
    try {
      const result = await postMovement(api, 'use', { lotId: lots[0]!.id, quantity: 1 }, newKey());
      setUsed({ id: result.movement.id, title: `Used one ${name}` });
      changed();
    } catch (error) {
      setSaid(undoRefusal(error));
    }
    setBusy(false);
  };

  const move = () =>
    actions.start(
      asset
        ? { type: 'moveThing', assetId: asset.id, name, from: asset.place ? { id: asset.place.id, name: asset.place.path.at(-1)! } : null }
        : { type: 'move', product: acting, lots },
    );

  const wrong = async () => {
    setBusy(true);
    try {
      await notThisOne(api, { productId: product.id, assetId: asset?.id ?? null } as Parameters<typeof notThisOne>[1]);
      setSaid('Noted. It will rank lower for words like these.');
    } catch {
      setSaid('That was not noted. Try again.');
    }
    setBusy(false);
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
      <Paper elevation={0} sx={{ ...panel, display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
        <Picture picture={asset?.picture ?? product.picture} alt={name} use="list" categoryId={product.categoryId} retry={false} />
        <Box sx={{ flex: 1, minWidth: 120, overflowWrap: 'anywhere' }}>
          <Typography sx={{ fontWeight: 700 }}>{name}</Typography>
          <Typography variant="body2" color="text.secondary">
            {[place ? placeName([place.propertyName, ...place.path]) : 'No place yet', counted ? `Counted ${dateLabel(counted.slice(0, 10))}.` : null].filter(Boolean).join('. ')}
          </Typography>
        </Box>
        <Typography variant="h5" component="span">
          {amount(total, product.unit)}
        </Typography>
        <Button component={RouterLink} to={asset ? `/inventory/assets/${asset.id}` : `/inventory/products/${product.id}`} variant="outlined" color="inherit" sx={ACTION}>
          Open
        </Button>
      </Paper>
      {used && <DoneRow key={used.id} title={used.title} movementIds={[used.id]} onChanged={changed} />}
      <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap' }}>
        {write && !asset && lots.length > 0 && (
          <Button variant="outlined" color="inherit" startIcon={<RemoveIcon />} disabled={busy} onClick={() => void useOne()} sx={ACTION}>
            I used one
          </Button>
        )}
        {write && (asset || lots.length > 0) && (
          <Button variant="outlined" color="inherit" startIcon={<ArrowForwardIcon />} onClick={move} sx={ACTION}>
            {!asset && total > 1 ? 'Move them' : 'Move it'}
          </Button>
        )}
        <Button variant="outlined" color="inherit" disabled={busy} onClick={() => void wrong()} sx={ACTION}>
          Not the right one
        </Button>
      </Box>
      {said && (
        <Typography variant="body2" role="status">
          {said}
        </Typography>
      )}
      {actions.element}
    </Box>
  );
}
