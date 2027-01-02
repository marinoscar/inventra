import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Autocomplete, Button, Stack, TextField } from '@mui/material';
import { usePlatformHost } from '@marinoscar/platform-web/core';

import { createPlace, listPlaces, listProperties, type Place, type Property } from './api';
import { errorMessage } from './errors';
import { PlaceDialog, type PlaceValues } from './PlaceDialog';
import { fullPath, isInBranch, placeIndex } from './tree';

/** Where something is: a place, or (`placeId: null`) a property's top level. */
export interface PlaceSelection {
  propertyId: string;
  placeId: string | null;
}

export interface PlacePickerProps {
  value: PlaceSelection | null;
  onChange: (value: PlaceSelection | null) => void;
  label?: string;
  /** Offer only this property; otherwise every active property. */
  propertyId?: string;
  /** Also offer each property itself (a move to the top level). */
  allowTopLevel?: boolean;
  /** This place and everything inside it cannot be chosen. */
  disabledBranchId?: string;
  /** This place and what is inside it are listed first. */
  firstBranchId?: string | null;
  /** Focused as it appears, which lists the places at once. */
  autoFocus?: boolean;
}

interface Option {
  key: string;
  label: string;
  selection: PlaceSelection;
  disabled: boolean;
  first?: boolean;
  /** The "add a place" row, with what was typed. */
  add?: string;
}

const optionKey = (selection: PlaceSelection) => `${selection.propertyId}:${selection.placeId ?? ''}`;

/**
 * Choose a place by typing any part of its full path, so two "Shelf 1" can be
 * told apart; add one without leaving the form. Reused by every form that asks
 * "where".
 */
export function PlacePicker({ value, onChange, label = 'Place', propertyId, allowTopLevel = false, disabledBranchId, firstBranchId, autoFocus }: PlacePickerProps) {
  const { api, viewer } = usePlatformHost();
  const canWrite = viewer.hasPermission('places:write');
  const [data, setData] = useState<{ property: Property; places: Place[] }[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const properties = (await listProperties(api)).filter((property) => !propertyId || property.id === propertyId);
      setData(await Promise.all(properties.map(async (property) => ({ property, places: await listPlaces(api, property.id) }))));
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [api, propertyId]);

  useEffect(() => {
    void load();
  }, [load]);

  /** Every property and place, with whether it may be chosen here. */
  const all = useMemo<Option[]>(
    () =>
      (data ?? []).flatMap(({ property, places }) => {
        const index = placeIndex(places);
        return [
          { key: optionKey({ propertyId: property.id, placeId: null }), label: fullPath(property), selection: { propertyId: property.id, placeId: null }, disabled: false },
          ...places.map((place) => ({
            key: optionKey({ propertyId: property.id, placeId: place.id }),
            label: fullPath(property, place),
            selection: { propertyId: property.id, placeId: place.id },
            disabled: disabledBranchId !== undefined && isInBranch(index, place.id, disabledBranchId),
            first: Boolean(firstBranchId) && isInBranch(index, place.id, firstBranchId!),
          })),
        ];
      }),
    [data, disabledBranchId, firstBranchId],
  );
  const options = useMemo(
    () => all.filter((option) => allowTopLevel || option.selection.placeId !== null).sort((a, b) => Number(Boolean(b.first)) - Number(Boolean(a.first))),
    [all, allowTopLevel],
  );
  const selected = value ? (all.find((option) => option.key === optionKey(value)) ?? null) : null;
  const parents = all.filter((option) => !option.disabled);
  const canAdd = canWrite && parents.length > 0;

  const add = async ({ name, kind, parent }: PlaceValues) => {
    const target = parents.find((option) => option.key === parent)!.selection;
    const place = await createPlace(api, { propertyId: target.propertyId, parentId: target.placeId, name, kind });
    await load();
    setAdding(null);
    onChange({ propertyId: place.propertyId, placeId: place.id });
  };

  return (
    <Stack spacing={1}>
      {error && (
        <Alert
          severity="error"
          action={
            <Button color="inherit" onClick={() => void load()}>
              Retry
            </Button>
          }
        >
          {error}
        </Alert>
      )}
      <Autocomplete<Option>
        // The clear and open buttons are touch targets too.
        sx={{ '& .MuiAutocomplete-popupIndicator, & .MuiAutocomplete-clearIndicator': { width: 44, height: 44 } }}
        options={options}
        value={selected}
        loading={data === null && !error}
        autoHighlight
        openOnFocus
        getOptionLabel={(option) => option.label}
        getOptionKey={(option) => option.key}
        getOptionDisabled={(option) => option.disabled}
        isOptionEqualToValue={(option, other) => option.key === other.key}
        filterOptions={(candidates, { inputValue }) => {
          const text = selected?.label === inputValue ? '' : inputValue.trim();
          const words = text.toLowerCase().split(/\s+/).filter(Boolean);
          const found = candidates.filter((option) => words.every((word) => option.label.toLowerCase().includes(word)));
          if (!canAdd) return found;
          return [...found, { key: 'add', label: text ? `Add "${text}"` : 'Add a new place', selection: { propertyId: '', placeId: null }, disabled: false, add: text }];
        }}
        onChange={(_, option) => {
          if (option?.add !== undefined) setAdding(option.add);
          else onChange(option?.selection ?? null);
        }}
        renderInput={(params) => <TextField {...params} label={label} autoFocus={autoFocus} />}
      />
      {adding !== null && (
        <PlaceDialog
          title="Add place"
          submitLabel="Add place"
          initial={{ name: adding, parent: selected && !selected.disabled ? selected.key : parents[0]?.key }}
          parents={parents.map((option) => ({ value: option.key, label: option.label }))}
          onSubmit={add}
          onClose={() => setAdding(null)}
        />
      )}
    </Stack>
  );
}
