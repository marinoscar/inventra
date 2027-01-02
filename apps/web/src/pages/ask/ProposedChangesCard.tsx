// Changes waiting for a yes. The API works out what each does and whether it can
// still be done; success is shown only after it answered that it committed.
import { useState } from 'react';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Divider, Paper, Stack, TextField, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import CheckIcon from '@mui/icons-material/Check';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import PlaceOutlinedIcon from '@mui/icons-material/PlaceOutlined';
import RemoveIcon from '@mui/icons-material/Remove';
import { usePlatformHost } from '@marinoscar/platform-web/core';

import { PlacePicker, type PlaceSelection } from '../properties/PlacePicker';
import { confirmProposal, dismissProposal, editProposal, getProposal, type Change, type Proposal, type Refusal } from './api';
import { DoneRow, panel } from './Done';

const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const ACTION = { minHeight: 44 } as const;

const PROBLEMS: Record<string, string> = {
  NOT_ENOUGH_STOCK: 'There is not enough left.',
  PLACE_NOT_FOUND: 'Choose a place.',
  ALREADY_THERE: 'It is already there.',
};

const title = (count: number) => (count === 1 ? 'One change to confirm' : `${(WORDS[count] ?? String(count)).replace(/^./, (c) => c.toUpperCase())} changes to confirm`);

const input = (change: Change) => change.command.input ?? {};

/** The button says what it does. */
function verb(changes: Change[]): string {
  if (changes.length === 2) return 'Record both';
  if (changes.length > 2) return `Record all ${WORDS[changes.length] ?? changes.length}`;
  const [only] = changes;
  const quantity = input(only!).quantity;
  switch (only!.command.type) {
    case 'item.create':
    case 'movement.receive':
      return typeof quantity === 'number' ? `Add ${quantity}` : 'Add it';
    case 'purchase.record':
      return 'Record it';
    case 'movement.move':
      return 'Move';
    case 'movement.use':
      return 'Record it';
    default:
      return 'Confirm';
  }
}

const PLACEABLE = ['item.create', 'movement.receive', 'movement.move'];
const EDITABLE = [...PLACEABLE, 'movement.use', 'movement.adjust', 'movement.dispose'];

const needsPlace = (change: Change) =>
  PLACEABLE.includes(change.command.type) && !(input(change).placeId ?? input(change).toPlaceId);

function Icon({ type }: { type: string }) {
  const Shape = type === 'movement.use' || type === 'movement.dispose' ? RemoveIcon : type === 'movement.move' ? ArrowForwardIcon : type.endsWith('create') || type === 'movement.receive' || type === 'purchase.record' ? AddIcon : EditOutlinedIcon;
  return (
    <Box sx={{ width: 44, height: 44, borderRadius: 2, bgcolor: 'background.paper', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
      <Shape fontSize="small" aria-hidden />
    </Box>
  );
}

const amountKey = (change: Change) => (change.command.type === 'movement.adjust' ? 'countedQuantity' : 'quantity');

/** The values of the changes, each editable before confirming. */
function EditDialog({ changes, only, onSave, onClose }: { changes: Change[]; only: number | null; onSave: (edits: Array<Record<string, unknown>>) => Promise<boolean>; onClose: () => void }) {
  const shown = changes.filter((change) => EDITABLE.includes(change.command.type) && (only === null || change.index === only));
  const [values, setValues] = useState<Record<number, { quantity: string; name: string; brand: string; model: string; place: PlaceSelection | null }>>(() =>
    Object.fromEntries(
      shown.map((change) => {
        const of = input(change);
        const text = (key: string) => (of[key] === undefined || of[key] === null ? '' : String(of[key]));
        return [change.index, { quantity: text(amountKey(change)), name: text('name'), brand: text('brand'), model: text('model'), place: null }];
      }),
    ),
  );
  const [busy, setBusy] = useState(false);
  const set = (index: number, patch: object) => setValues((all) => ({ ...all, [index]: { ...all[index]!, ...patch } }));

  const save = async () => {
    const edits = shown.flatMap((change) => {
      const value = values[change.index]!;
      const of = input(change);
      const edit: Record<string, unknown> = {};
      const quantity = Number(value.quantity);
      if (value.quantity !== '' && quantity !== of[amountKey(change)]) edit[amountKey(change)] = quantity;
      if (value.place?.placeId) edit.placeId = value.place.placeId;
      if (change.command.type === 'item.create') {
        const words = (['name', 'brand', 'model'] as const).filter((key) => value[key] !== String(of[key] ?? ''));
        if (words.length) {
          const item: Record<string, unknown> = { ...of };
          for (const key of words) item[key] = value[key].trim() || undefined;
          edit.item = item;
        }
      }
      return Object.keys(edit).length ? [{ index: change.index, ...edit }] : [];
    });
    if (!edits.length) return onClose();
    setBusy(true);
    if (await onSave(edits)) onClose();
    else setBusy(false);
  };

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>Edit before confirming</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }} divider={<Divider />}>
          {shown.map((change) => {
            const value = values[change.index]!;
            const creates = change.command.type === 'item.create';
            return (
              <Stack key={change.index} spacing={2}>
                <Typography sx={{ fontWeight: 600 }}>{change.summary}</Typography>
                {creates && !change.subject.productId && (
                  <>
                    <TextField label="Name" value={value.name} onChange={(event) => set(change.index, { name: event.target.value })} />
                    <TextField label="Brand" value={value.brand} onChange={(event) => set(change.index, { brand: event.target.value })} />
                    <TextField label="Model" value={value.model} onChange={(event) => set(change.index, { model: event.target.value })} />
                  </>
                )}
                {(value.quantity !== '' || change.command.type === 'movement.adjust') && (
                  <TextField
                    label="How many"
                    type="number"
                    value={value.quantity}
                    onChange={(event) => set(change.index, { quantity: event.target.value })}
                    slotProps={{ htmlInput: { min: 0, step: 'any', inputMode: 'decimal' } }}
                  />
                )}
                {PLACEABLE.includes(change.command.type) && (
                  <PlacePicker label={change.command.type === 'movement.move' ? 'To' : 'Place'} value={value.place} onChange={(place) => set(change.index, { place })} />
                )}
              </Stack>
            );
          })}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button color="inherit" onClick={onClose} sx={ACTION}>
          Cancel
        </Button>
        <Button variant="contained" disabled={busy} onClick={() => void save()} sx={ACTION}>
          Save
        </Button>
      </DialogActions>
    </Dialog>
  );
}

const detail = (change: Change) => {
  if (change.problem) return PROBLEMS[change.problem] ?? 'This can no longer be done.';
  if (needsPlace(change)) return `${typeof input(change).quantity === 'number' ? `${input(change).quantity}, ` : ''}no place yet`;
  return null;
};

export function ProposedChangesCard({ proposal: given, onChanged }: { proposal: Proposal; onChanged: () => void }) {
  const { api, viewer } = usePlatformHost();
  const [proposal, setProposal] = useState(given);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ severity: 'warning' | 'error'; text: string } | null>(null);
  const [editing, setEditing] = useState<{ only: number | null } | null>(null);
  const allowed = viewer.hasPermission('inventory:write');
  const { changes, status } = proposal;

  /** What a refusal leaves to show: the new before and after, or how the proposal ended. */
  const refused = async (error: unknown) => {
    const { code, details, message } = error as Refusal;
    if (code === 'PROPOSAL_STALE' && details?.proposal) {
      setProposal(details.proposal);
      setNotice({ severity: 'warning', text: 'Things changed since this was worked out. Nothing was recorded. Check it again, then confirm.' });
      return;
    }
    if (code === 'PROPOSAL_EXPIRED' || code === 'PROPOSAL_CLOSED') await getProposal(api, proposal.id).then(setProposal, () => undefined);
    const problems = details?.problems?.map((each) => PROBLEMS[each.problem] ?? each.problem).join(' ');
    setNotice({ severity: 'error', text: [message ?? 'Not recorded. Try again.', problems].filter(Boolean).join(' ') });
  };

  const run = async (work: () => Promise<Proposal>) => {
    setBusy(true);
    setNotice(null);
    try {
      const next = await work();
      setProposal(next);
      if (next.status === 'confirmed') onChanged();
      return true;
    } catch (error) {
      await refused(error);
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (status === 'confirmed') {
    return (
      <DoneRow
        title={changes.length === 1 ? 'Recorded' : `Recorded ${changes.length} changes`}
        detail={changes.map((change) => change.summary).join('. ')}
        movementIds={proposal.movementIds}
        onChanged={onChanged}
      />
    );
  }
  if (status !== 'open') {
    return (
      <Typography color="text.secondary">{status === 'dismissed' ? 'Dismissed. Nothing was recorded.' : 'This is more than a day old. Ask again.'}</Typography>
    );
  }

  const blocked = changes.some((change) => change.problem);
  return (
    <Paper elevation={0} component="section" aria-label={title(changes.length)} sx={panel}>
      <Typography variant="h6" component="h3" sx={{ mb: 1 }}>
        {title(changes.length)}
      </Typography>
      <Stack divider={<Divider />}>
        {changes.map((change) => (
          <Box key={change.index} sx={{ display: 'flex', alignItems: 'center', gap: 2, py: 1.5, flexWrap: 'wrap' }}>
            <Icon type={change.command.type} />
            <Box sx={{ flex: 1, minWidth: 160, overflowWrap: 'anywhere' }}>
              <Typography sx={{ fontWeight: 600 }}>{change.summary}</Typography>
              {detail(change) && (
                <Typography variant="body2" color={change.problem ? 'warning' : 'text.secondary'}>
                  {detail(change)}
                </Typography>
              )}
            </Box>
            {allowed && needsPlace(change) && (
              <Button variant="outlined" color="inherit" startIcon={<PlaceOutlinedIcon />} onClick={() => setEditing({ only: change.index })} sx={ACTION}>
                Choose a place
              </Button>
            )}
          </Box>
        ))}
      </Stack>
      {notice && (
        <Alert severity={notice.severity} sx={{ my: 1 }}>
          {notice.text}
        </Alert>
      )}
      {allowed && (
        <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', pt: 1 }}>
          <Button variant="contained" startIcon={<CheckIcon />} disabled={busy || blocked} onClick={() => void run(() => confirmProposal(api, proposal.id, proposal.updatedAt))} sx={ACTION}>
            {verb(changes)}
          </Button>
          {changes.some((change) => EDITABLE.includes(change.command.type)) && (
            <Button variant="outlined" color="inherit" startIcon={<EditOutlinedIcon />} disabled={busy} onClick={() => setEditing({ only: null })} sx={ACTION}>
              Edit
            </Button>
          )}
          <Button variant="outlined" color="inherit" disabled={busy} onClick={() => void run(() => dismissProposal(api, proposal.id))} sx={ACTION}>
            Dismiss
          </Button>
        </Box>
      )}
      {editing && (
        <EditDialog changes={changes} only={editing.only} onClose={() => setEditing(null)} onSave={(edits) => run(() => editProposal(api, proposal.id, edits))} />
      )}
    </Paper>
  );
}
