import { useCallback, useEffect, useState, type ReactNode, useRef } from 'react';
import {
  Alert,
  Box,
  Button,
  ButtonBase,
  Chip,
  CircularProgress,
  Container,
  IconButton,
  Link,
  Menu,
  MenuItem,
  Stack,
  Typography,
  useMediaQuery,
} from '@mui/material';
import { useTheme } from '@mui/material/styles';
import AddIcon from '@mui/icons-material/Add';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import RemoveIcon from '@mui/icons-material/Remove';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import MoreVertIcon from '@mui/icons-material/MoreVert';
import PlaceOutlinedIcon from '@mui/icons-material/PlaceOutlined';
import AddPhotoAlternateOutlinedIcon from '@mui/icons-material/AddPhotoAlternateOutlined';
import { isPlatformApiError, usePlatformHost } from '@marinoscar/platform-web/core';
import { Link as RouterLink, useNavigate, useParams } from 'react-router-dom';

import { isDocument, type Evidence, type PictureData } from '../../pictures/api';
import { Picture } from '../../pictures/Picture';
import { useItemPictures } from '../../pictures/useItemPictures';
import { ConfirmDialog } from '../properties/ConfirmDialog';
import { pickOrder } from './actions/lots';
import { useStockActions } from './actions/useStockActions';
import { Card } from './Card';
import { EditItemDialog } from './EditItemDialog';
import { useCompletion } from './CompletionCard';
import { useEvidenceCard } from './EvidenceCard';
import { WebCard } from './WebCard';
import { FindCard } from './FindCard';
import { proofsFor } from './evidenceApi';
import { HistoryCard } from './HistoryCard';
import { usePurchaseCard, usePurchases } from './PurchaseCard';
import {
  amount,
  attributeRows,
  categoryOf,
  dateLabel,
  getProduct,
  placeName,
  setProductArchived,
  timeLabel,
  type Fact,
  type Lot,
  type PlaceRef,
  type Product,
  type ProductDetail,
} from './itemApi';
import { SourceBadge } from './SourceBadge';

// The product screen, and the parts the screen of one tracked thing shares with it.

const action = { minHeight: 44 } as const;

/** Loads one record: loading, not found, failed with Retry, or the record. */
export function useRecord<T>(load: () => Promise<T>) {
  const [state, setState] = useState<{ data?: T; missing?: boolean; error?: string }>({});
  const reload = useCallback(async () => {
    try {
      setState({ data: await load() });
    } catch (e) {
      const status = isPlatformApiError(e) ? e.status : 0;
      // 400: the address does not hold an id at all.
      if (status === 404 || status === 400) setState({ missing: true });
      else setState({ error: isPlatformApiError(e) ? e.message : 'Could not reach the server. Try again.' });
    }
  }, [load]);
  useEffect(() => {
    setState({});
    void reload();
  }, [reload]);
  return { ...state, reload };
}

export function RecordState({ missing, error, onRetry }: { missing?: boolean; error?: string; onRetry: () => void }) {
  if (missing) {
    return (
      <Alert severity="warning">
        This item is not here.{' '}
        <Link component={RouterLink} to="/inventory">
          Back to Inventory
        </Link>
      </Alert>
    );
  }
  if (error) {
    return (
      <Alert
        severity="error"
        action={
          <Button color="inherit" onClick={onRetry} sx={action}>
            Retry
          </Button>
        }
      >
        {error}
      </Alert>
    );
  }
  return (
    <Box sx={{ display: 'grid', placeItems: 'center', py: 8 }}>
      <CircularProgress aria-label="Loading" />
    </Box>
  );
}

const sentence = (text: string) => (/[.?]$/.test(text) ? text : `${text}.`);

export interface HeaderAction {
  label: string;
  icon: ReactNode;
  onClick: () => void;
  /** On a phone this one is in the menu, so the others fit in one row. */
  phoneMenu?: boolean;
}

export interface ItemHeaderProps {
  title: string;
  product: Product;
  /** The headline on the right: "You have 10", "It is in Attic". */
  aside: { label: string; value: string; note?: string; warn?: boolean };
  archivedAt: string | null;
  canWrite: boolean;
  /** What happened to it, the main one first. */
  actions?: HeaderAction[];
  /** More entries of the menu. */
  more?: Array<{ label: string; onClick: () => void }>;
  onEdit: () => void;
  onArchive: () => void;
  onRestore: () => void;
  /** The main picture, whole; without one the category's icon stands for the item. */
  picture?: PictureData | null;
  onOpenPictures: () => void;
}

export function ItemHeader({
  title,
  product,
  aside,
  archivedAt,
  canWrite,
  actions = [],
  more = [],
  onEdit,
  onArchive,
  onRestore,
  picture,
  onOpenPictures,
}: ItemHeaderProps) {
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const theme = useTheme();
  const phone = useMediaQuery(theme.breakpoints.down('sm'));
  const category = categoryOf(product.categoryId);
  const about = product.usedFor ?? product.description;
  const subtitle = [about && sentence(about), category && sentence(category.label)].filter(Boolean).join(' ');
  const buttons = actions.filter((each) => !(phone && each.phoneMenu));
  const entries = [
    ...actions.filter((each) => phone && each.phoneMenu),
    { label: 'Edit', onClick: onEdit },
    ...more,
    { label: archivedAt ? 'Restore' : 'Archive', onClick: archivedAt ? onRestore : onArchive },
  ];

  return (
    <Stack spacing={2} sx={{ mb: 3 }}>
      {archivedAt && (
        <Alert
          severity="warning"
          action={
            canWrite && (
              <Button color="inherit" onClick={onRestore} sx={action}>
                Restore
              </Button>
            )
          }
        >
          Archived {timeLabel(archivedAt)}. It is hidden from your inventory.
        </Alert>
      )}
      {/* A phone shows the picture beside the count, with the actions under them. */}
      <Box
        sx={{
          display: 'grid',
          columnGap: 3,
          rowGap: 2,
          alignItems: 'center',
          gridTemplateColumns: { xs: 'auto minmax(0, 1fr)', md: 'auto minmax(0, 1fr) minmax(0, auto)' },
          gridTemplateAreas: {
            xs: '"title title" "picture aside" "actions actions"',
            md: '"picture title aside" "picture actions aside"',
          },
        }}
      >
        <Box sx={{ gridArea: 'picture', position: 'relative', width: 120, height: 120 }}>
          <Picture picture={picture} alt={title} use="whole" categoryId={product.categoryId} sizes="120px" sx={{ borderRadius: 4, ...(picture && picture.backdrop !== 'white' && { bgcolor: '#292929' }) }} />
          {picture && (
            <ButtonBase
              aria-label="Open pictures"
              focusRipple
              onClick={onOpenPictures}
              sx={{ position: 'absolute', inset: 0, borderRadius: 4, zIndex: 1, '&.Mui-focusVisible': { outline: 2, outlineStyle: 'solid', outlineColor: 'primary.main' } }}
            />
          )}
        </Box>
        <Box sx={{ gridArea: 'title', minWidth: 0, alignSelf: { md: 'end' } }}>
          <Typography variant="h4" component="h1" sx={{ overflowWrap: 'anywhere' }}>
            {title}
          </Typography>
          {subtitle && <Typography color="text.secondary">{subtitle}</Typography>}
        </Box>
        <Box sx={{ gridArea: 'actions', alignSelf: { md: 'start' }, minWidth: 0 }}>
          {canWrite && (
            <Stack direction="row" useFlexGap spacing={{ xs: 1, sm: 1.5 }} sx={{ flexWrap: 'wrap', alignItems: 'center' }}>
              {buttons.map((each, index) => (
                <Button
                  key={each.label}
                  variant={index === 0 ? 'contained' : 'outlined'}
                  color={index === 0 ? 'primary' : 'inherit'}
                  startIcon={each.icon}
                  onClick={each.onClick}
                  // Three of them and the menu fit one row of a 360 px phone.
                  sx={{ ...action, flex: { xs: '1 1 0', sm: '0 0 auto' }, px: { xs: 0.5, sm: 2 }, '& .MuiButton-startIcon': { mr: { xs: 0.5, sm: 1 } } }}
                >
                  {each.label}
                </Button>
              ))}
              <IconButton aria-label="More actions" onClick={(e) => setMenu(e.currentTarget)} sx={{ width: 44, height: 44 }}>
                <MoreVertIcon />
              </IconButton>
              <Menu anchorEl={menu} open={menu !== null} onClose={() => setMenu(null)}>
                {entries.map((entry) => (
                  <MenuItem
                    key={entry.label}
                    sx={action}
                    onClick={() => {
                      setMenu(null);
                      entry.onClick();
                    }}
                  >
                    {entry.label}
                  </MenuItem>
                ))}
              </Menu>
            </Stack>
          )}
        </Box>
        <Box sx={{ gridArea: 'aside', maxWidth: { md: 260 }, overflowWrap: 'anywhere' }}>
          <Typography variant="body2" color="text.secondary">
            {aside.label}
          </Typography>
          <Typography variant="h4" component="p" color={aside.warn ? 'warning.main' : undefined}>
            {aside.value}
          </Typography>
          {aside.note && (
            <Typography variant="body2" color="text.secondary">
              {aside.note}
            </Typography>
          )}
        </Box>
      </Box>
    </Stack>
  );
}

export interface DetailRow {
  field: string;
  label: string;
  value: string;
  fact?: Fact;
}

/** What the category, the brand and the person say about a product. */
export function productRows(product: Product, facts: Fact[]): DetailRow[] {
  const known = new Map(facts.filter((fact) => fact.productId === product.id).map((fact) => [fact.field, fact]));
  const rows = [
    ...(product.brand ? [{ field: 'brand', label: 'Brand', value: product.brand }] : []),
    ...(product.model ? [{ field: 'model', label: 'Model', value: product.model }] : []),
    ...attributeRows(product),
    ...product.extraDetails.map(({ label, value }) => ({ field: 'extraDetails', label, value })),
    ...(product.keepAtLeast !== null
      ? [{ field: 'keepAtLeast', label: 'Keep at least', value: amount(product.keepAtLeast, product.unit) }]
      : []),
  ];
  return rows.map((row) => ({ ...row, fact: known.get(row.field) }));
}

/** Each detail with how it is known, and the files that prove it. */
export function Details({ rows, files = [] }: { rows: DetailRow[]; files?: Evidence[] }) {
  return (
    <Card title="Details">
      {rows.length === 0 && (
        <Typography color="text.secondary" sx={{ pt: 2 }}>
          Nothing more is known yet.
        </Typography>
      )}
      <Box component="dl" sx={{ m: 0 }}>
        {rows.map((row, index) => (
          <Stack
            key={`${row.field}-${index}`}
            direction="row"
            spacing={2}
            sx={{ justifyContent: 'space-between', py: 1.25, borderBottom: 1, borderColor: 'divider' }}
          >
            <Typography component="dt" color="text.secondary">
              {row.label}
            </Typography>
            <Box component="dd" sx={{ m: 0, textAlign: 'right', overflowWrap: 'anywhere' }}>
              <Typography sx={{ fontWeight: 600 }}>{row.value}</Typography>
              {row.fact && <SourceBadge fact={row.fact} proofs={proofsFor(files, row.fact)} />}
            </Box>
          </Stack>
        ))}
      </Box>
    </Card>
  );
}

export function PlaceRow({ place, extra, right }: { place: PlaceRef | null; extra: string[]; right?: string }) {
  const line = [place?.propertyName, ...extra].filter(Boolean).join('. ');
  return (
    <Stack component="li" direction="row" spacing={2} sx={{ alignItems: 'center', py: 1.5, borderBottom: 1, borderColor: 'divider' }}>
      <Box sx={{ width: 44, height: 44, borderRadius: 2, bgcolor: 'action.hover', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
        <PlaceOutlinedIcon color={place ? 'primary' : 'warning'} aria-hidden />
      </Box>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        {place ? (
          <Typography sx={{ fontWeight: 600 }}>{placeName(place.path)}</Typography>
        ) : (
          <Typography sx={{ fontWeight: 600 }} color="warning.main">
            No place yet
          </Typography>
        )}
        <Typography variant="body2" color="text.secondary">
          {line}
        </Typography>
      </Box>
      {right && (
        <Typography variant="h6" component="p">
          {right}
        </Typography>
      )}
    </Stack>
  );
}

const lotNotes = (lot: Lot) => [
  ...(lot.state === 'open' ? [lot.openedOn ? `Opened ${dateLabel(lot.openedOn)}` : 'Opened'] : []),
  ...(lot.acquiredOn ? [`Bought ${dateLabel(lot.acquiredOn)}`] : []),
  ...(lot.expiresOn ? [`Expires ${dateLabel(lot.expiresOn)}`] : []),
];

const list = { listStyle: 'none', m: 0, p: 0 } as const;

/** A lot that has been used up is kept for its history, and is not something held. */
export const heldLots = (product: ProductDetail) => product.lots.filter((lot) => lot.quantity > 0);

function headline(product: ProductDetail) {
  const things = product.assets.filter((asset) => !asset.archivedAt).length;
  const counted = product.lots.flatMap((lot) => lot.lastConfirmedAt ?? []).sort().at(-1);
  if (heldLots(product).length === 0 && things > 0) return { label: 'You have', value: `${things}`, note: 'tracked one by one' };
  return {
    label: 'You have',
    value: amount(product.totalQuantity, product.unit),
    note: counted ? `counted ${timeLabel(counted)}` : 'not counted yet',
  };
}

function ProductScreen({ product, reload }: { product: ProductDetail; reload: () => Promise<void> }) {
  const { api, viewer } = usePlatformHost();
  const [dialog, setDialog] = useState<'edit' | 'archive' | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const held = product.totalQuantity;
  const lots = heldLots(product);
  const stock = useStockActions(() => void reload());
  const canWrite = viewer.hasPermission('inventory:write');
  const navigate = useNavigate();
  const openFile = (file: Evidence) => void navigate(`/evidence/${file.id}`);
  const pictures = useItemPictures({ subject: { type: 'product', id: product.id }, picture: product.picture, title: product.name, canWrite, onChanged: reload, onOpenFile: openFile });
  const bought = usePurchases({ productId: product.id });
  // The card is made below: its hook needs the dialog this one opens.
  const filesSaved = useRef<(ids: string[]) => void>(() => undefined);
  const evidence = useEvidenceCard({
    onFiles: (ids) => filesSaved.current(ids),
    subject: { key: 'productId', id: product.id },
    also: [
      ...heldLots(product).map((lot) => ({ key: 'lotId' as const, id: lot.id })),
      ...(bought.purchases ?? []).map((purchase) => ({ key: 'purchaseId' as const, id: purchase.id })),
    ],
    canWrite: canWrite && !product.archivedAt,
    onChanged: reload,
    // The viewer holds this record's own photos; anything else opens on its page.
    onOpen: (file) => (!isDocument(file) && file.links.some((link) => link.productId === product.id) ? pictures.open(file.id) : openFile(file)),
  });

  const ordered = pickOrder(product.lots);
  const completion = useCompletion({
    productId: product.id,
    name: product.name,
    canWrite: canWrite && !product.archivedAt,
    onFiles: evidence.add,
    onAdded: () => {
      void reload();
      void bought.reload();
    },
  });
  filesSaved.current = completion.read;
  const purchase = usePurchaseCard({
    subject: { productId: product.id },
    counted: product.assets.length === 0,
    canWrite: canWrite && !product.archivedAt,
    targets: [
      ...heldLots(product).map((lot) => ({ key: 'lotId' as const, id: lot.id, label: `${amount(lot.quantity, product.unit)}, ${lot.place ? placeName(lot.place.path) : 'no place yet'}`, quantity: lot.quantity })),
      ...product.assets.filter((asset) => !asset.archivedAt).map((asset) => ({ key: 'assetId' as const, id: asset.id, label: asset.name ?? product.name, quantity: 1 })),
    ],
    files: evidence.files,
    state: bought,
  });
  const first = ordered[0]?.place;
  const lotAction = (label: string, type: 'use' | 'move' | 'fix', icon: ReactNode, phoneMenu = false) => ({
    label,
    icon,
    phoneMenu,
    onClick: () => stock.start({ type, product, lots: ordered }),
  });
  const add = {
    label: 'Add',
    icon: <AddIcon />,
    onClick: () => stock.start({ type: 'add', product, place: first ? { propertyId: first.propertyId, placeId: first.id } : null }),
  };
  // Nothing happens to an archived item until it is restored; a product that is
  // only tracked one by one has no count to change.
  const stockActions: HeaderAction[] =
    ordered.length > 0
      ? [lotAction('Use', 'use', <RemoveIcon />), add, lotAction('Move', 'move', <ArrowForwardIcon />), lotAction('Fix count', 'fix', <EditOutlinedIcon />, true)]
      : product.assets.length === 0
        ? [add]
        : [];
  const addFile = { label: 'Add photo or document', icon: <AddPhotoAlternateOutlinedIcon />, onClick: () => evidence.add(), phoneMenu: ordered.length > 0 };
  const actions: HeaderAction[] = product.archivedAt ? [] : [...stockActions, addFile];

  const restore = async () => {
    setFailure(null);
    try {
      await setProductArchived(api, product.id, false);
      await reload();
    } catch (e) {
      setFailure(isPlatformApiError(e) ? e.message : 'Could not reach the server. Try again.');
    }
  };

  return (
    <>
      <ItemHeader
        title={product.name}
        product={product}
        aside={headline(product)}
        archivedAt={product.archivedAt}
        canWrite={canWrite}
        picture={pictures.main}
        onOpenPictures={() => pictures.open()}
        actions={actions}
        more={purchase.menu}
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
          {(lots.length > 0 || product.assets.length === 0) && (
            <Card title="Where they are">
              {lots.length === 0 && (
                <Typography color="text.secondary" sx={{ pt: 2 }}>
                  None in stock.
                </Typography>
              )}
              <Box component="ul" sx={list}>
                {lots.map((lot) => (
                  <PlaceRow key={lot.id} place={lot.place} extra={lotNotes(lot)} right={amount(lot.quantity, product.unit)} />
                ))}
              </Box>
            </Card>
          )}
          {product.assets.length > 0 && (
            <Card title="Tracked one by one">
              <Box component="ul" sx={list}>
                {product.assets.map((asset) => (
                  <Box component="li" key={asset.id} sx={{ py: 1.5, borderBottom: 1, borderColor: 'divider' }}>
                    <Link component={RouterLink} to={`/inventory/assets/${asset.id}`} sx={{ display: 'inline-block', minHeight: 44, fontWeight: 600 }}>
                      {asset.name ?? product.name}
                    </Link>
                    <Typography variant="body2" color="text.secondary">
                      {[asset.place ? placeName(asset.place.path) : 'No place yet', asset.archivedAt && 'Archived'].filter(Boolean).join('. ')}
                    </Typography>
                  </Box>
                ))}
              </Box>
            </Card>
          )}
          {!product.archivedAt && <WebCard key={product.updatedAt} productId={product.id} onAdded={() => void reload()} />}
          {completion.card}
          {evidence.card}
          <HistoryCard subject={{ productId: product.id }} unit={product.unit} purchases={bought.purchases} refresh={product} onChanged={() => void reload()} />
        </Stack>
        <Stack spacing={3} sx={{ minWidth: 0 }}>
          {purchase.card}
          <Details rows={productRows(product, product.facts)} files={evidence.files} />
          <FindCard product={product} canEdit={canWrite && !product.archivedAt} onSaved={() => void reload()} />
        </Stack>
      </Box>
      {stock.element}
      {pictures.element}
      {evidence.element}
      {purchase.element}
      {dialog === 'edit' && <EditItemDialog product={product} onSaved={() => void reload()} onClose={() => setDialog(null)} />}
      {dialog === 'archive' && (
        <ConfirmDialog
          title={`Archive ${product.name}?`}
          text={
            product.assets.some((asset) => !asset.archivedAt)
              ? `It is hidden from your inventory with the things you track under it${held > 0 ? ` and the ${amount(held, product.unit)} in stock` : ''}. Restore brings them back.`
              : held > 0
              ? `You still have ${amount(held, product.unit)}. They are hidden with it and the count is kept. Restore brings them back.`
              : 'It is hidden from your inventory. Its history is kept, and you can restore it.'
          }
          confirmLabel="Archive"
          onConfirm={async () => {
            await setProductArchived(api, product.id, true, held > 0);
            await reload();
            setDialog(null);
          }}
          onClose={() => setDialog(null)}
        />
      )}
    </>
  );
}

/** `/inventory/products/:id`: something you count, and everything known about it. */
export function ItemPage() {
  const { id = '' } = useParams();
  const { api } = usePlatformHost();
  const { data, missing, error, reload } = useRecord(useCallback(() => getProduct(api, id), [api, id]));
  return (
    <Container maxWidth="lg" sx={{ py: 3 }}>
      {data ? <ProductScreen product={data} reload={reload} /> : <RecordState missing={missing} error={error} onRetry={() => void reload()} />}
    </Container>
  );
}
