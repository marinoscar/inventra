import { useCallback, useState, useRef } from 'react';
import { Alert, Box, Container, Link, Stack } from '@mui/material';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import AddPhotoAlternateOutlinedIcon from '@mui/icons-material/AddPhotoAlternateOutlined';
import { isPlatformApiError, usePlatformHost } from '@marinoscar/platform-web/core';
import { Link as RouterLink, useNavigate, useParams } from 'react-router-dom';

import { isDocument, type Evidence } from '../../pictures/api';
import { useItemPictures } from '../../pictures/useItemPictures';
import { ConfirmDialog } from '../properties/ConfirmDialog';
import { useStockActions } from './actions/useStockActions';
import { Card } from './Card';
import { EditItemDialog } from './EditItemDialog';
import { useCompletion } from './CompletionCard';
import { useEvidenceCard } from './EvidenceCard';
import { FindCard } from './FindCard';
import { HistoryCard } from './HistoryCard';
import { usePurchaseCard, usePurchases } from './PurchaseCard';
import { Details, ItemHeader, PlaceRow, RecordState, heldLots, productRows, useRecord, type DetailRow } from './ItemPage';
import { CONDITIONS, dateLabel, getAsset, getProduct, placeName, setAssetArchived, setProductArchived, timeLabel, type Asset, type Fact, type ProductDetail } from './itemApi';

const list = { listStyle: 'none', m: 0, p: 0 } as const;

export function assetRows(asset: Asset, facts: Fact[]): DetailRow[] {
  const known = new Map(facts.filter((fact) => fact.assetId === asset.id).map((fact) => [fact.field, fact]));
  const rows = [
    ...(asset.serialNumber ? [{ field: 'serialNumber', label: 'Serial number', value: asset.serialNumber }] : []),
    { field: 'condition', label: 'Condition', value: CONDITIONS[asset.condition] },
    ...(asset.acquiredOn ? [{ field: 'acquiredOn', label: 'Bought', value: dateLabel(asset.acquiredOn) }] : []),
  ];
  return rows.map((row) => ({ ...row, fact: known.get(row.field) }));
}

function AssetScreen({ asset, product, reload }: { asset: Asset; product: ProductDetail; reload: () => Promise<void> }) {
  const { api, viewer } = usePlatformHost();
  const [dialog, setDialog] = useState<'edit' | 'archive' | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const title = asset.name ?? product.name;
  const checked = asset.lastConfirmedAt ? `Checked ${timeLabel(asset.lastConfirmedAt)}` : undefined;
  const { place } = asset;

  // Archiving the product hides its things too, so either date means "archived".
  const archivedAt = asset.archivedAt ?? product.archivedAt;

  const stock = useStockActions(() => void reload());
  const canWrite = viewer.hasPermission('inventory:write');
  const navigate = useNavigate();
  const openFile = (file: Evidence) => void navigate(`/evidence/${file.id}`);
  const pictures = useItemPictures({ subject: { type: 'asset', id: asset.id }, picture: asset.picture, title, canWrite, onChanged: reload, onOpenFile: openFile });
  const bought = usePurchases({ assetId: asset.id });
  // The card is made below: its hook needs the dialog this one opens.
  const filesSaved = useRef<(ids: string[]) => void>(() => undefined);
  const evidence = useEvidenceCard({
    onFiles: (ids) => filesSaved.current(ids),
    subject: { key: 'assetId', id: asset.id },
    // A manual or receipt of the product is this thing's too, and so is its purchase's.
    also: [{ key: 'productId', id: product.id }, ...(bought.purchases ?? []).map((purchase) => ({ key: 'purchaseId' as const, id: purchase.id }))],
    canWrite: canWrite && !archivedAt,
    onChanged: reload,
    onOpen: (file) => (!isDocument(file) && file.links.some((link) => link.assetId === asset.id) ? pictures.open(file.id) : openFile(file)),
  });
  const completion = useCompletion({
    productId: product.id,
    assetId: asset.id,
    name: title,
    canWrite: canWrite && !archivedAt,
    onFiles: evidence.add,
    onAdded: () => {
      void reload();
      void bought.reload();
    },
  });
  filesSaved.current = completion.read;
  const purchase = usePurchaseCard({
    subject: { assetId: asset.id },
    counted: false,
    canWrite: canWrite && !archivedAt,
    targets: [{ key: 'assetId', id: asset.id, label: title, quantity: 1 }],
    files: evidence.files,
    state: bought,
  });
  const thing = { assetId: asset.id, name: title, from: place ? { id: place.id, name: placeName(place.path) } : null };

  const restore = async () => {
    setFailure(null);
    try {
      if (product.archivedAt) await setProductArchived(api, product.id, false);
      if (asset.archivedAt) await setAssetArchived(api, asset.id, false);
      await reload();
    } catch (e) {
      setFailure(isPlatformApiError(e) ? e.message : 'Could not reach the server. Try again.');
      // The product may have been restored before the thing was refused.
      await reload();
    }
  };

  return (
    <>
      <ItemHeader
        title={title}
        product={product}
        aside={
          place
            ? { label: 'It is in', value: place.path.at(-1) ?? placeName(place.path), note: place.propertyName }
            : { label: 'It is in', value: 'No place yet', warn: true }
        }
        archivedAt={archivedAt}
        canWrite={canWrite}
        picture={pictures.main}
        onOpenPictures={() => pictures.open()}
        actions={
          archivedAt
            ? []
            : [
                { label: 'Move', icon: <ArrowForwardIcon />, onClick: () => stock.start({ type: 'moveThing', ...thing }) },
                { label: 'Add photo or document', icon: <AddPhotoAlternateOutlinedIcon />, onClick: () => evidence.add() },
              ]
        }
        more={archivedAt ? [] : [...purchase.menu, { label: 'Get rid of', onClick: () => stock.start({ type: 'dispose', ...thing }) }]}
        onEdit={() => setDialog('edit')}
        onArchive={() => setDialog('archive')}
        onRestore={() => void restore()}
      />
      {failure && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {failure}
        </Alert>
      )}
      <Box sx={{ display: 'grid', gap: 3, alignItems: 'start', gridTemplateColumns: { xs: '1fr', md: 'minmax(0, 2fr) minmax(0, 1fr)' } }}>
        <Stack spacing={3}>
          <Card title="Where it is">
            <Box component="ul" sx={list}>
              <PlaceRow place={place} extra={checked ? [checked] : []} />
            </Box>
          </Card>
          {(heldLots(product).length > 0 || product.assets.length > 1) && (
            <Link component={RouterLink} to={`/inventory/products/${product.id}`} sx={{ minHeight: 44 }}>
              Everything of this kind you have
            </Link>
          )}
          {completion.card}
          {evidence.card}
          <HistoryCard subject={{ assetId: asset.id }} unit={product.unit} purchases={bought.purchases} refresh={asset} onChanged={() => void reload()} />
        </Stack>
        <Stack spacing={3} sx={{ minWidth: 0 }}>
          {purchase.card}
          <Details rows={[...productRows(product, product.facts), ...assetRows(asset, product.facts)]} files={evidence.files} />
          <FindCard product={product} canEdit={canWrite && !archivedAt} onSaved={() => void reload()} />
        </Stack>
      </Box>
      {stock.element}
      {pictures.element}
      {evidence.element}
      {purchase.element}
      {dialog === 'edit' && <EditItemDialog product={product} asset={asset} onSaved={() => void reload()} onClose={() => setDialog(null)} />}
      {dialog === 'archive' && (
        <ConfirmDialog
          title={`Archive ${title}?`}
          text="It is hidden from your inventory. Its history is kept, and you can restore it."
          confirmLabel="Archive"
          onConfirm={async () => {
            await setAssetArchived(api, asset.id, true);
            await reload();
            setDialog(null);
          }}
          onClose={() => setDialog(null)}
        />
      )}
    </>
  );
}

/** `/inventory/assets/:id`: one thing you track, and everything known about it. */
export function AssetPage() {
  const { id = '' } = useParams();
  const { api } = usePlatformHost();
  const load = useCallback(async () => {
    const asset = await getAsset(api, id);
    return { asset, product: await getProduct(api, asset.productId) };
  }, [api, id]);
  const { data, missing, error, reload } = useRecord(load);
  return (
    <Container maxWidth="lg" sx={{ py: 3 }}>
      {data ? <AssetScreen {...data} reload={reload} /> : <RecordState missing={missing} error={error} onRetry={() => void reload()} />}
    </Container>
  );
}
