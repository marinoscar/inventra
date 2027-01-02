// "Where it came from" on an item screen, and its form
// (docs/images/mock/item-story.png, item-count.png).
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Alert, Box, Button, ButtonBase, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField, Typography } from '@mui/material';
import AccessTimeIcon from '@mui/icons-material/AccessTime';
import AddIcon from '@mui/icons-material/Add';
import DescriptionOutlinedIcon from '@mui/icons-material/DescriptionOutlined';
import ShoppingCartOutlinedIcon from '@mui/icons-material/ShoppingCartOutlined';
import { isPlatformApiError, usePlatformHost } from '@marinoscar/platform-web/core';
import { useNavigate } from 'react-router-dom';

import { altText, isDocument, type Evidence } from '../../pictures/api';
import { ConfirmDialog } from '../properties/ConfirmDialog';
import { Card } from './Card';
import { dateLabel } from './itemApi';
import {
  addPurchaseLines,
  createPurchase,
  deletePurchase,
  linesOf,
  listPurchases,
  money,
  paid,
  returnWords,
  shortDay,
  updatePurchase,
  type Purchase,
  type PurchaseSubject,
} from './purchaseApi';

const action = { minHeight: 44 } as const;
const said = (e: unknown) => (isPlatformApiError(e) ? e.message : 'Could not reach the server. Try again.');

/** One lot or tracked thing a new purchase can be about. */
export interface Bought {
  key: 'lotId' | 'assetId';
  id: string;
  label: string;
  quantity: number;
}

/** The purchases of one record: loading, failed with Retry, or the list. */
export function usePurchases(subject: PurchaseSubject) {
  const { api } = usePlatformHost();
  const [purchases, setPurchases] = useState<Purchase[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const productId = 'productId' in subject ? subject.productId : undefined;
  const assetId = 'assetId' in subject ? subject.assetId : undefined;
  const reload = useCallback(async () => {
    try {
      const found = await listPurchases(api, productId ? { productId } : { assetId: assetId! });
      setPurchases(found.items);
      setError(null);
    } catch (e) {
      setError(said(e));
    }
  }, [api, productId, assetId]);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { purchases, error, reload };
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <Stack direction="row" spacing={2} sx={{ justifyContent: 'space-between', py: 1.25, borderBottom: 1, borderColor: 'divider' }}>
      <Typography component="dt" color="text.secondary">
        {label}
      </Typography>
      <Typography component="dd" sx={{ m: 0, textAlign: 'right', fontWeight: 600, overflowWrap: 'anywhere' }}>
        {value}
      </Typography>
    </Stack>
  );
}

function Tile({ children, on = false }: { children: ReactNode; on?: boolean }) {
  return (
    <Box sx={{ width: 44, height: 44, borderRadius: 2, bgcolor: on ? 'action.selected' : 'action.hover', color: on ? 'primary.main' : 'inherit', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
      {children}
    </Box>
  );
}

function Single({ purchase, subject }: { purchase: Purchase; subject: PurchaseSubject }) {
  const navigate = useNavigate();
  const lines = linesOf(purchase, subject);
  const price = paid(purchase, lines);
  const warranty = lines.flatMap((line) => line.warrantyUntil ?? []).sort().at(-1);
  const back = returnWords(purchase);
  return (
    <>
      <Box component="dl" sx={{ m: 0 }}>
        {purchase.seller && <Row label="Seller" value={purchase.seller} />}
        {purchase.purchasedOn && <Row label="Bought" value={dateLabel(purchase.purchasedOn)} />}
        {price && <Row label="Price" value={price} />}
        {purchase.orderNumber && <Row label="Order" value={purchase.orderNumber} />}
        {purchase.invoiceNumber && <Row label="Invoice" value={purchase.invoiceNumber} />}
        {warranty && <Row label="Warranty until" value={dateLabel(warranty)} />}
      </Box>
      {back && (
        <Stack direction="row" spacing={2} sx={{ alignItems: 'center', py: 1.5 }}>
          <Tile on={back.open}>
            <AccessTimeIcon aria-hidden />
          </Tile>
          <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontWeight: 600 }}>{back.title}</Typography>
            <Typography variant="body2" color="text.secondary">
              {back.detail}
            </Typography>
          </Box>
        </Stack>
      )}
      <Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: 'wrap', mt: back ? 0 : 1.5 }}>
        {purchase.documents.map((file) => (
          <Button key={file.evidenceId} variant="outlined" color="inherit" startIcon={<DescriptionOutlinedIcon />} sx={action} onClick={() => void navigate(`/evidence/${file.evidenceId}`)}>
            {file.kind === 'invoice' ? 'Open invoice' : 'Open document'}
          </Button>
        ))}
      </Stack>
    </>
  );
}

/** "4 on Dec 12, $11.96. Order PL-5531" */
function summary(purchase: Purchase, subject: PurchaseSubject): string {
  const lines = linesOf(purchase, subject);
  const count = lines.reduce((sum, line) => sum + (line.quantity ?? 0), 0);
  const when = purchase.purchasedOn && shortDay(purchase.purchasedOn);
  const first = [count ? `${count}${when ? ` on ${when}` : ''}` : when, paid(purchase, lines)].filter(Boolean).join(', ');
  const number = purchase.orderNumber ? `Order ${purchase.orderNumber}` : purchase.invoiceNumber ? `Invoice ${purchase.invoiceNumber}` : '';
  const back = returnWords(purchase);
  return [first, number, back?.open ? `Return ${purchase.returnByBasis === 'estimated' ? 'by an estimated' : 'by'} ${shortDay(purchase.returnBy!)}` : ''].filter(Boolean).join('. ');
}

export interface PurchaseCardProps {
  subject: PurchaseSubject;
  /** A counted item: "Where they came from". */
  counted: boolean;
  purchases: Purchase[] | null;
  error: string | null;
  canWrite: boolean;
  targets: Bought[];
  onRetry: () => void;
  onAdd: () => void;
  onOpen: (purchase: Purchase) => void;
}

export function PurchaseCard({ subject, counted, purchases, error, canWrite, targets, onRetry, onAdd, onOpen }: PurchaseCardProps) {
  const title = counted && (purchases?.length ?? 0) > 1 ? 'Where they came from' : 'Where it came from';
  return (
    <Card title={title}>
      {error && (
        <Alert severity="error" sx={{ mt: 2 }} action={<Button color="inherit" onClick={onRetry} sx={action}>Retry</Button>}>
          {error}
        </Alert>
      )}
      {!purchases && !error && (
        <Box sx={{ display: 'grid', placeItems: 'center', py: 3 }}>
          <CircularProgress aria-label="Loading purchases" />
        </Box>
      )}
      {purchases?.length === 0 && (
        <>
          <Typography color="text.secondary" sx={{ py: 2 }}>
            Nothing is recorded about buying it.
          </Typography>
          {canWrite && targets.length > 0 && (
            <Button variant="outlined" color="inherit" startIcon={<AddIcon />} onClick={onAdd} sx={action}>
              Add purchase
            </Button>
          )}
        </>
      )}
      {purchases?.length === 1 && <Single purchase={purchases[0]!} subject={subject} />}
      {purchases && purchases.length > 1 && (
        <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
          {purchases.map((purchase) => (
            <Box component="li" key={purchase.id} sx={{ borderBottom: 1, borderColor: 'divider' }}>
              <ButtonBase focusRipple onClick={() => onOpen(purchase)} sx={{ width: '100%', textAlign: 'left', py: 1.5, gap: 2, '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main' } }}>
                <Tile>
                  <ShoppingCartOutlinedIcon aria-hidden />
                </Tile>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography sx={{ fontWeight: 600 }}>{purchase.seller ?? 'Seller not known'}</Typography>
                  <Typography variant="body2" color="text.secondary">
                    {summary(purchase, subject)}
                  </Typography>
                </Box>
              </ButtonBase>
            </Box>
          ))}
        </Box>
      )}
    </Card>
  );
}

export interface PurchaseDialogProps {
  subject: PurchaseSubject;
  /** Absent: a new purchase. */
  purchase?: Purchase;
  targets: Bought[];
  files: Evidence[];
  onSaved: () => void;
  onClose: () => void;
}

const number = (text: string) => (text.trim() === '' ? null : Number(text));
const word = (text: string) => text.trim() || null;
const str = (value: number | string | null | undefined) => (value === null || value === undefined ? '' : String(value));

/** Record or change a purchase. Every field is optional; the API says what it needs. */
export function PurchaseDialog({ subject, purchase, targets, files, onSaved, onClose }: PurchaseDialogProps) {
  const { api } = usePlatformHost();
  const line = purchase ? linesOf(purchase, subject)[0] : undefined;
  const initial = {
    seller: str(purchase?.seller),
    purchasedOn: str(purchase?.purchasedOn),
    unitPrice: str(line?.unitPrice),
    currency: purchase ? str(purchase.currency) : 'USD',
    orderNumber: str(purchase?.orderNumber),
    invoiceNumber: str(purchase?.invoiceNumber),
    // An estimate is not a value to keep: leave the field empty.
    returnBy: purchase?.returnByBasis === 'estimated' ? '' : str(purchase?.returnBy),
    returnDays: str(purchase?.returnDays),
    warrantyUntil: str(line?.warrantyUntil),
  };
  const [values, setValues] = useState(initial);
  const [target, setTarget] = useState(targets[0]?.id ?? '');
  const [quantity, setQuantity] = useState(() => str(targets[0]?.quantity));
  const [document, setDocument] = useState('');
  const [failure, setFailure] = useState<string | null>(null);
  const [existing, setExisting] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const busy = useRef(false);

  const chosen = targets.find((each) => each.id === target);
  const documents = files.filter((file) => isDocument(file) && !purchase?.documents.some((each) => each.evidenceId === file.id));

  const fields = () => ({
    seller: word(values.seller),
    purchasedOn: word(values.purchasedOn),
    currency: word(values.currency.toUpperCase()),
    orderNumber: word(values.orderNumber),
    invoiceNumber: word(values.invoiceNumber),
    returnBy: word(values.returnBy),
    returnDays: number(values.returnDays),
  });
  const newLine = () => ({
    ...(chosen ? { [chosen.key]: chosen.id } : {}),
    quantity: chosen?.key === 'assetId' ? 1 : number(quantity),
    unitPrice: number(values.unitPrice),
    warrantyUntil: word(values.warrantyUntil),
  });
  const evidenceIds = document ? [document] : [];

  const save = async (work: () => Promise<unknown>) => {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    setFailure(null);
    setExisting(null);
    try {
      await work();
      onSaved();
      onClose();
    } catch (e) {
      setFailure(said(e));
      const details = isPlatformApiError(e) && e.code === 'PURCHASE_EXISTS' ? (e.details as { purchaseId?: string } | undefined) : undefined;
      if (details?.purchaseId && !purchase) setExisting(details.purchaseId);
      busy.current = false;
      setSaving(false);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const next = fields();
    if (!purchase) {
      // Only what was filled in.
      const given = Object.fromEntries(Object.entries(next).filter(([, value]) => value !== null));
      void save(() => createPurchase(api, { ...given, lines: [newLine()], evidenceIds }));
      return;
    }
    // Only what differs is sent.
    const patch: Record<string, unknown> = Object.fromEntries(
      Object.entries(next).filter(([key]) => values[key as keyof typeof values] !== initial[key as keyof typeof initial]),
    );
    if (line && (values.unitPrice !== initial.unitPrice || values.warrantyUntil !== initial.warrantyUntil)) {
      patch.lines = [{ id: line.id, unitPrice: number(values.unitPrice), warrantyUntil: word(values.warrantyUntil) }];
    }
    void save(async () => {
      if (Object.keys(patch).length) await updatePurchase(api, purchase.id, patch);
      if (evidenceIds.length) await addPurchaseLines(api, purchase.id, { evidenceIds });
    });
  };

  const field = (key: keyof typeof values, label: string, type: 'text' | 'date' | 'number' = 'text', helperText?: string) => (
    <TextField
      label={label}
      type={type}
      value={values[key]}
      helperText={helperText}
      onChange={(event) => setValues((all) => ({ ...all, [key]: event.target.value }))}
      slotProps={{ inputLabel: type === 'date' ? { shrink: true } : undefined, htmlInput: type === 'number' ? { min: 0, step: 'any', inputMode: 'decimal' } : undefined }}
      fullWidth
    />
  );

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <form onSubmit={submit} noValidate>
        <DialogTitle>{purchase ? 'Edit purchase' : 'Add purchase'}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {failure && (
              <Alert
                severity={existing ? 'warning' : 'error'}
                action={
                  existing && (
                    <Button color="inherit" sx={action} onClick={() => void save(() => addPurchaseLines(api, existing, { lines: [newLine()], evidenceIds }))}>
                      Add to that purchase
                    </Button>
                  )
                }
              >
                {failure}
              </Alert>
            )}
            {!purchase && targets.length > 1 && (
              <TextField
                select
                label="Which one"
                value={target}
                onChange={(event) => {
                  setTarget(event.target.value);
                  setQuantity(str(targets.find((each) => each.id === event.target.value)?.quantity));
                }}
              >
                {targets.map((each) => (
                  <MenuItem key={each.id} value={each.id}>
                    {each.label}
                  </MenuItem>
                ))}
              </TextField>
            )}
            {field('seller', 'Seller')}
            {field('purchasedOn', 'Bought', 'date')}
            {!purchase && chosen?.key === 'lotId' && (
              <TextField label="How many" type="number" value={quantity} onChange={(event) => setQuantity(event.target.value)} slotProps={{ htmlInput: { min: 0, step: 'any', inputMode: 'decimal' } }} />
            )}
            {(!purchase || line) && field('unitPrice', chosen?.key === 'lotId' ? 'Price each' : 'Price', 'number', line?.quantity && line.quantity > 1 ? `For one of ${line.quantity}` : undefined)}
            {field('currency', 'Currency')}
            {field('orderNumber', 'Order number')}
            {field('invoiceNumber', 'Invoice number')}
            {field('returnBy', 'Return by', 'date')}
            {field('returnDays', 'Days this seller allows returns', 'number', 'Used when there is no return date. The date is then shown as estimated.')}
            {(!purchase || line) && field('warrantyUntil', 'Warranty until', 'date')}
            {documents.length > 0 && (
              <TextField select label="Receipt or invoice" value={document} onChange={(event) => setDocument(event.target.value)}>
                <MenuItem value="">None</MenuItem>
                {documents.map((file) => (
                  <MenuItem key={file.id} value={file.id}>
                    {altText(file)}
                  </MenuItem>
                ))}
              </TextField>
            )}
            {purchase && purchase.total !== null && <Typography color="text.secondary">Total {money(purchase.total, purchase.currency)}</Typography>}
          </Stack>
        </DialogContent>
        <DialogActions sx={{ flexWrap: 'wrap' }}>
          {purchase && (
            <Button color="error" onClick={() => setRemoving(true)} sx={{ ...action, mr: 'auto' }}>
              Delete purchase
            </Button>
          )}
          <Button color="inherit" onClick={onClose} sx={action}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={saving} sx={action}>
            Save
          </Button>
        </DialogActions>
      </form>
      {removing && purchase && (
        <ConfirmDialog
          title="Delete this purchase?"
          text="The record of buying it is removed. The items and the files stay."
          confirmLabel="Delete"
          onConfirm={async () => {
            await deletePurchase(api, purchase.id);
            onSaved();
            onClose();
          }}
          onClose={() => setRemoving(false)}
        />
      )}
    </Dialog>
  );
}

/** The card, its form and the header's menu entry, for an item screen. */
export function usePurchaseCard({ subject, counted, canWrite, targets, files, state }: {
  subject: PurchaseSubject;
  counted: boolean;
  canWrite: boolean;
  targets: Bought[];
  files: Evidence[];
  state: ReturnType<typeof usePurchases>;
}) {
  const [editing, setEditing] = useState<{ purchase?: Purchase } | null>(null);
  const { purchases, error, reload } = state;
  const only = purchases?.length === 1 ? purchases[0] : undefined;
  const menu = !canWrite
    ? []
    : [
        ...(only ? [{ label: 'Edit purchase', onClick: () => setEditing({ purchase: only }) }] : []),
        ...(purchases?.length && targets.length ? [{ label: 'Add purchase', onClick: () => setEditing({}) }] : []),
      ];
  return {
    menu,
    card: (
      <PurchaseCard
        subject={subject}
        counted={counted}
        purchases={purchases}
        error={error}
        canWrite={canWrite}
        targets={targets}
        onRetry={() => void reload()}
        onAdd={() => setEditing({})}
        onOpen={(purchase) => (canWrite ? setEditing({ purchase }) : undefined)}
      />
    ),
    element: editing && (
      <PurchaseDialog subject={subject} purchase={editing.purchase} targets={targets} files={files} onSaved={() => void reload()} onClose={() => setEditing(null)} />
    ),
  };
}
