// The same change for all that are ticked: a place, a category, or not at all.
import { useState, type ReactNode } from 'react';
import { Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, TextField, Typography, useMediaQuery, useTheme } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import PlaceOutlinedIcon from '@mui/icons-material/PlaceOutlined';
import { CATEGORIES } from '@app/shared';

import { PlacePicker, type PlaceSelection } from '../../properties/PlacePicker';
import type { BulkChange } from '../api';
import { count } from '../display';
import { action } from './Shell';
import type { ReviewState } from './useReview';

type Open = 'place' | 'category' | 'reject' | null;

export function BulkActions({ r, ids }: { r: ReviewState; ids: string[] }) {
  const [open, setOpen] = useState<Open>(null);
  const things = count(ids.length, 'thing', 'things');
  const close = () => setOpen(null);
  const apply = async (change: BulkChange) => {
    // A refusal is said on the page, so the dialog goes either way.
    close();
    await r.bulk(ids, change);
  };
  const none = ids.length === 0 || r.busy;
  const button = { ...action, borderColor: 'divider' } as const;
  return (
    <>
      <Button variant="outlined" color="inherit" startIcon={<PlaceOutlinedIcon />} disabled={none} onClick={() => setOpen('place')} sx={button}>
        Set a place
      </Button>
      <Button variant="outlined" color="inherit" disabled={none} onClick={() => setOpen('category')} sx={button}>
        Category
      </Button>
      <Button variant="outlined" color="inherit" startIcon={<CloseIcon />} disabled={none} onClick={() => setOpen('reject')} sx={button}>
        Do not add
      </Button>
      {open === 'place' && <PlaceChoice things={things} insideOf={r.place.placeId} onClose={close} onChoose={(placeId) => void apply({ placeId })} />}
      {open === 'category' && <CategoryChoice things={things} onClose={close} onChoose={(categoryId) => void apply({ categoryId })} />}
      {open === 'reject' && (
        <Choice title={`Do not add ${things}?`} confirm="Do not add" onClose={close} onConfirm={() => void apply({ reject: true })}>
          <Typography>They are set aside. The photos are kept.</Typography>
        </Choice>
      )}
    </>
  );
}

function Choice({ title, confirm, disabled, onClose, onConfirm, children }: { title: string; confirm: string; disabled?: boolean; onClose: () => void; onConfirm: () => void; children: ReactNode }) {
  const theme = useTheme();
  const phone = useMediaQuery(theme.breakpoints.down('sm'));
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs" fullScreen={phone} aria-labelledby="bulk-title">
      <DialogTitle id="bulk-title">{title}</DialogTitle>
      <DialogContent sx={{ pt: '8px !important' }}>{children}</DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button color="inherit" onClick={onClose} sx={action}>
          Cancel
        </Button>
        <Button variant="contained" disabled={disabled} onClick={onConfirm} sx={action}>
          {confirm}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function PlaceChoice({ things, insideOf, onClose, onChoose }: { things: string; insideOf: string | null; onClose: () => void; onChoose: (placeId: string | null) => void }) {
  const [value, setValue] = useState<PlaceSelection | null>(null);
  return (
    <Choice title={`Set a place for ${things}`} confirm="Set place" disabled={!value?.placeId} onClose={onClose} onConfirm={() => onChoose(value!.placeId)}>
      <PlacePicker label="Place" firstBranchId={insideOf} value={value} onChange={setValue} />
      <Button color="inherit" onClick={() => onChoose(null)} sx={{ ...action, mt: 1, textDecoration: 'underline', px: 0 }}>
        Put them with the rest
      </Button>
    </Choice>
  );
}

function CategoryChoice({ things, onClose, onChoose }: { things: string; onClose: () => void; onChoose: (categoryId: string | null) => void }) {
  const [value, setValue] = useState<string | null>(null);
  return (
    <Choice title={`Category for ${things}`} confirm="Set category" disabled={value === null} onClose={onClose} onConfirm={() => onChoose(value || null)}>
      <TextField select fullWidth label="Category" value={value ?? ''} onChange={(event) => setValue(event.target.value)}>
        <MenuItem value="">Not set</MenuItem>
        {CATEGORIES.map((category) => (
          <MenuItem key={category.id} value={category.id}>
            {category.label}
          </MenuItem>
        ))}
      </TextField>
    </Choice>
  );
}
