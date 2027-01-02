import { Box, Button, FormHelperText, IconButton, MenuItem, Stack, TextField, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import CloseIcon from '@mui/icons-material/Close';
import { CATEGORIES } from '@app/shared';

import { CategoryFields } from '../inventory/CategoryFields';
import { categoryOf, type FieldErrors } from '../inventory/itemApi';
import { PlacePicker } from '../properties/PlacePicker';
import type { Proposal } from './api';
import type { Draft } from './draft';
import type { Places } from './usePlaces';

export interface ProposalEditorProps {
  proposal: Proposal;
  draft: Draft;
  onChange: (draft: Draft) => void;
  errors: FieldErrors;
  places: Places;
  /** The one-thing form asks name, category and count itself, and its place is "Where does it go?". */
  without?: 'basics';
}

const two = { display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } } as const;

/** Every value accepting would save, each one changeable. */
export function ProposalEditor({ proposal, draft, onChange, errors, places, without }: ProposalEditorProps) {
  const set = (patch: Partial<Draft>) => onChange({ ...draft, ...patch });
  const text = (key: 'name' | 'brand' | 'model' | 'description' | 'usedFor' | 'looks' | 'alsoCalled' | 'labelText', label: string, max: number, extra = {}) => (
    <TextField
      label={label}
      value={draft[key]}
      onChange={(event) => set({ [key]: event.target.value })}
      error={Boolean(errors[key])}
      helperText={errors[key]}
      fullWidth
      slotProps={{ htmlInput: { maxLength: max } }}
      {...extra}
    />
  );

  /** The known products this could be: the one chosen and the matcher's candidates. */
  const known = new Map<string, string>([
    ...(proposal.match?.candidates ?? []).map((each) => [each.productId, each.name] as const),
    ...(proposal.product ? [[proposal.product.id, proposal.product.name] as const] : []),
  ]);
  const category = categoryOf(draft.categoryId || null);
  const isNew = draft.productId === '';

  return (
    <Stack spacing={2}>
      {known.size > 0 && (
        <TextField select label="Which item is it?" value={draft.productId} onChange={(event) => set({ productId: event.target.value })} fullWidth slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}>
          <MenuItem value="">A new item</MenuItem>
          {[...known].map(([id, name]) => (
            <MenuItem key={id} value={id}>
              {name}
            </MenuItem>
          ))}
        </TextField>
      )}
      {!isNew && <FormHelperText>Adds to the item you have. Its own details stay as they are.</FormHelperText>}

      {without !== 'basics' && (
        <>
          {isNew && text('name', 'Name', 200)}
          <Box sx={two}>
            {isNew && <CategorySelect draft={draft} onChange={onChange} errors={errors} />}
            <QuantityInput draft={draft} onChange={onChange} errors={errors} />
          </Box>
        </>
      )}

      {isNew && category && category.attributes.length > 0 && (
        <Box sx={two}>
          <CategoryFields category={category} values={draft.attributes} errors={errors} onChange={(key, value) => set({ attributes: { ...draft.attributes, [key]: value } })} />
        </Box>
      )}

      {isNew && (
        <>
          <Box sx={two}>
            {text('brand', 'Brand', 120)}
            {text('model', 'Model', 120)}
          </Box>
          {text('usedFor', 'Good for', 500)}
          {text('description', 'Description', 2000, { multiline: true, minRows: 2 })}
          {text('looks', 'Looks like', 500)}
          {text('alsoCalled', 'Also called (separate with commas)', 1600)}
          {text('labelText', 'Text on the label', 1000, { multiline: true })}
          {draft.extraDetails.map((detail, index) => (
            <Stack key={index} direction="row" spacing={1} sx={{ alignItems: 'center' }}>
              {(['label', 'value'] as const).map((key) => (
                <TextField
                  key={key}
                  label={key === 'label' ? `Detail ${index + 1}` : `Value ${index + 1}`}
                  value={detail[key]}
                  onChange={(event) => set({ extraDetails: draft.extraDetails.map((each, i) => (i === index ? { ...each, [key]: event.target.value } : each)) })}
                  fullWidth
                />
              ))}
              <IconButton aria-label={`Remove detail ${index + 1}`} onClick={() => set({ extraDetails: draft.extraDetails.filter((_, i) => i !== index) })} sx={{ width: 44, height: 44 }}>
                <CloseIcon />
              </IconButton>
            </Stack>
          ))}
          {errors.extraDetails && <FormHelperText error>{errors.extraDetails}</FormHelperText>}
          <Button color="inherit" startIcon={<AddIcon />} onClick={() => set({ extraDetails: [...draft.extraDetails, { label: '', value: '' }] })} sx={{ minHeight: 44, alignSelf: 'flex-start' }}>
            Add a detail
          </Button>
        </>
      )}

      <Box sx={two}>
        <TextField select label="How it is tracked" value={draft.trackAs} onChange={(event) => set({ trackAs: event.target.value as Draft['trackAs'] })} fullWidth>
          <MenuItem value="stock">Something I count</MenuItem>
          <MenuItem value="asset">One thing I track</MenuItem>
        </TextField>
        {draft.trackAs === 'stock' && (
          <TextField
            label="Expires"
            type="date"
            value={draft.expiresOn}
            onChange={(event) => set({ expiresOn: event.target.value })}
            error={Boolean(errors.expiresOn)}
            helperText={errors.expiresOn}
            fullWidth
            slotProps={{ inputLabel: { shrink: true } }}
          />
        )}
      </Box>

      {without !== 'basics' && <PlaceOverride one={proposal} draft={draft} places={places} onChange={onChange} error={errors.placeId} />}
    </Stack>
  );
}

/** A place for this one alone; without it, it goes with the rest. */
export function PlaceOverride({ one, draft, places, onChange, error }: { one: Proposal; draft: Draft; places: Places; onChange: (draft: Draft) => void; error?: string }) {
  const own = places.options.find((option) => option.placeId === draft.placeId);
  return (
    <Box>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
        {draft.placeId ? `Goes somewhere else: ${own?.label ?? one.place?.path.join(', ') ?? ''}.` : 'Goes with the rest. Choose a place only if it differs.'}
      </Typography>
      <PlacePicker
        label="Place for this one"
        value={draft.placeId && own ? { propertyId: own.propertyId, placeId: own.placeId } : null}
        onChange={(selection) => onChange({ ...draft, placeId: selection?.placeId ?? '' })}
      />
      {error && <FormHelperText error>{error}</FormHelperText>}
    </Box>
  );
}

export function CategorySelect({ draft, onChange, errors }: { draft: Draft; onChange: (draft: Draft) => void; errors: FieldErrors }) {
  return (
    <TextField
      select
      label="Category"
      value={draft.categoryId}
      // The old category's values mean nothing in the new one.
      onChange={(event) => onChange({ ...draft, categoryId: event.target.value, attributes: {} })}
      error={Boolean(errors.categoryId)}
      helperText={errors.categoryId}
      fullWidth
    >
      <MenuItem value="">Not set</MenuItem>
      {CATEGORIES.map((category) => (
        <MenuItem key={category.id} value={category.id}>
          {category.label}
        </MenuItem>
      ))}
    </TextField>
  );
}

export function QuantityInput({ draft, onChange, errors }: { draft: Draft; onChange: (draft: Draft) => void; errors: FieldErrors }) {
  return (
    <TextField
      label="How many"
      type="number"
      value={draft.quantity}
      onChange={(event) => onChange({ ...draft, quantity: event.target.value })}
      error={Boolean(errors.quantity)}
      helperText={errors.quantity}
      fullWidth
      slotProps={{ htmlInput: { min: 0, step: 'any' } }}
    />
  );
}
