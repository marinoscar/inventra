import { useRef, useState, type FormEvent } from 'react';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField } from '@mui/material';
import { CATEGORIES } from '@app/shared';
import { usePlatformHost } from '@marinoscar/platform-web/core';

import { CategoryFields } from './CategoryFields';
import {
  CONDITIONS,
  categoryOf,
  formValues,
  saveErrors,
  toAttributes,
  updateAsset,
  updateProduct,
  type Asset,
  type AssetCondition,
  type FieldErrors,
  type Product,
} from './itemApi';

export interface EditItemDialogProps {
  product: Product;
  /** Set on the screen of one tracked thing: its own fields are edited too. */
  asset?: Asset;
  /** Called after something was saved. */
  onSaved: () => void;
  onClose: () => void;
}

const action = { minHeight: 44 } as const;
const blank = (value: string) => value.trim() || null;
const same = (a: object, b: object) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());

/**
 * Change what is known about an item. Only what differs is sent. Quantities and
 * places are not here: they change through their own actions (#26).
 */
export function EditItemDialog({ product, asset, onSaved, onClose }: EditItemDialogProps) {
  const { api } = usePlatformHost();
  /** An asset with its own name edits that one; otherwise the product's. */
  const ownName = asset?.name != null;

  const [name, setName] = useState(asset?.name ?? product.name);
  const [categoryId, setCategoryId] = useState(product.categoryId ?? '');
  const [attributes, setAttributes] = useState(() => formValues(product.attributes));
  const [brand, setBrand] = useState(product.brand ?? '');
  const [model, setModel] = useState(product.model ?? '');
  const [description, setDescription] = useState(product.description ?? '');
  const [keepAtLeast, setKeepAtLeast] = useState(product.keepAtLeast === null ? '' : String(product.keepAtLeast));
  const [serialNumber, setSerialNumber] = useState(asset?.serialNumber ?? '');
  const [condition, setCondition] = useState<AssetCondition>(asset?.condition ?? 'working');
  const [acquiredOn, setAcquiredOn] = useState(asset?.acquiredOn ?? '');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  /** The product as last saved, so a retry does not look stale to the API. */
  const saved = useRef(product);

  const category = categoryOf(categoryId || null);

  const changes = <T extends object>(before: T, after: Partial<T>) =>
    Object.fromEntries(Object.entries(after).filter(([key, value]) => value !== before[key as keyof T]));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    if (!name.trim()) {
      setErrors({ name: 'Give it a name' });
      return;
    }
    setSaving(true);
    setErrors({});
    setFailure(null);
    try {
      const before = saved.current;
      const patch: Record<string, unknown> = changes(before, {
        ...(ownName ? {} : { name: name.trim() }),
        brand: blank(brand),
        model: blank(model),
        description: blank(description),
        ...(asset ? {} : { keepAtLeast: keepAtLeast === '' ? null : Number(keepAtLeast) }),
      });
      const values = categoryId ? toAttributes(categoryId, attributes) : {};
      if ((categoryId || null) !== before.categoryId || !same(values, before.attributes)) {
        Object.assign(patch, { categoryId: categoryId || null, attributes: values });
      }
      let sent = false;
      if (Object.keys(patch).length) {
        saved.current = { ...before, ...(await updateProduct(api, before.id, { updatedAt: before.updatedAt, ...patch })) };
        sent = true;
      }
      if (asset) {
        const own = changes(asset, {
          ...(ownName ? { name: name.trim() } : {}),
          serialNumber: blank(serialNumber),
          condition,
          acquiredOn: acquiredOn || null,
        });
        if (Object.keys(own).length) {
          await updateAsset(api, asset.id, { updatedAt: asset.updatedAt, ...own });
          sent = true;
        }
      }
      if (sent) onSaved();
      onClose();
    } catch (e) {
      const { fields, message } = saveErrors(e);
      setErrors(fields);
      setFailure(message);
      setSaving(false);
    }
  };

  const textField = (field: string) => ({ error: Boolean(errors[field]), helperText: errors[field], fullWidth: true });

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <form onSubmit={submit} noValidate>
        <DialogTitle>Edit item</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {failure && <Alert severity="error">{failure}</Alert>}
            <TextField label="Name" required value={name} onChange={(e) => setName(e.target.value)} {...textField('name')} />
            <TextField
              select
              label="Category"
              value={categoryId}
              onChange={(e) => {
                setCategoryId(e.target.value);
                setAttributes(e.target.value === product.categoryId ? formValues(product.attributes) : {});
              }}
              {...textField('categoryId')}
            >
              <MenuItem value="">No category</MenuItem>
              {CATEGORIES.map((c) => (
                <MenuItem key={c.id} value={c.id}>
                  {c.label}
                </MenuItem>
              ))}
            </TextField>
            <Box sx={{ display: 'grid', gap: 2, alignItems: 'start', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } }}>
              {category && (
                <CategoryFields
                  category={category}
                  values={attributes}
                  errors={errors}
                  onChange={(key, value) => setAttributes((now) => ({ ...now, [key]: value }))}
                />
              )}
              <TextField label="Brand" value={brand} onChange={(e) => setBrand(e.target.value)} {...textField('brand')} />
              <TextField label="Model" value={model} onChange={(e) => setModel(e.target.value)} {...textField('model')} />
              {!asset && (
                <TextField
                  label="Keep at least"
                  type="number"
                  value={keepAtLeast}
                  onChange={(e) => setKeepAtLeast(e.target.value)}
                  {...textField('keepAtLeast')}
                  slotProps={{ htmlInput: { min: 0, step: 'any' } }}
                />
              )}
              {asset && (
                <>
                  <TextField
                    label="Serial number"
                    value={serialNumber}
                    onChange={(e) => setSerialNumber(e.target.value)}
                    {...textField('serialNumber')}
                  />
                  <TextField
                    select
                    label="Condition"
                    value={condition}
                    onChange={(e) => setCondition(e.target.value as AssetCondition)}
                    {...textField('condition')}
                  >
                    {Object.entries(CONDITIONS).map(([value, label]) => (
                      <MenuItem key={value} value={value}>
                        {label}
                      </MenuItem>
                    ))}
                  </TextField>
                  <TextField
                    label="Bought"
                    type="date"
                    value={acquiredOn}
                    onChange={(e) => setAcquiredOn(e.target.value)}
                    {...textField('acquiredOn')}
                    slotProps={{ inputLabel: { shrink: true } }}
                  />
                </>
              )}
            </Box>
            <TextField
              label="Description"
              multiline
              minRows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              {...textField('description')}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} sx={action}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={saving} sx={action}>
            Save
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
