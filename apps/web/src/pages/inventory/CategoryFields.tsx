import { MenuItem, Stack, TextField } from '@mui/material';
import { ATTRIBUTE_TEXT_MAX, UNITS, type AttributeDefinition, type CategoryDefinition } from '@app/shared';

import { choiceLabel, type FieldErrors } from './itemApi';

export interface CategoryFieldsProps {
  category: CategoryDefinition;
  values: Record<string, string>;
  /** Keyed by `attributes.<key>`. */
  errors?: FieldErrors;
  onChange: (key: string, value: string) => void;
}

const unitLabel = (id: string) => (UNITS as Record<string, { label: string }>)[id]?.label ?? id;

/**
 * The fields a category asks for, drawn from the registry. Each is one child of
 * the caller's grid; a number whose unit is picked keeps its unit beside it.
 */
export function CategoryFields({ category, values, errors = {}, onChange }: CategoryFieldsProps) {
  const unitKeys = new Set(category.attributes.flatMap((attribute) => attribute.unitKey ?? []));

  const field = (attribute: AttributeDefinition, label = attribute.label) => {
    const error = errors[`attributes.${attribute.key}`];
    const common = {
      key: attribute.key,
      label,
      value: values[attribute.key] ?? '',
      error: Boolean(error),
      helperText: error,
      fullWidth: true,
      onChange: (event: { target: { value: string } }) => onChange(attribute.key, event.target.value),
    };
    if (attribute.type === 'choice' || attribute.type === 'boolean') {
      const choices =
        attribute.type === 'boolean'
          ? [
              ['true', 'Yes'],
              ['false', 'No'],
            ]
          : (attribute.choices ?? []).map((choice) => [
              choice,
              choice in UNITS ? unitLabel(choice) : choiceLabel(choice),
            ]);
      return (
        <TextField {...common} key={attribute.key} select>
          <MenuItem value="">Not set</MenuItem>
          {choices.map(([value, text]) => (
            <MenuItem key={value} value={value}>
              {text}
            </MenuItem>
          ))}
        </TextField>
      );
    }
    return (
      <TextField
        {...common}
        key={attribute.key}
        type={attribute.type === 'number' ? 'number' : 'text'}
        slotProps={{
          htmlInput: attribute.type === 'number' ? { min: 0, step: 'any' } : { maxLength: ATTRIBUTE_TEXT_MAX },
          input: attribute.unit ? { endAdornment: attribute.unit } : {},
        }}
      />
    );
  };

  return (
    <>
      {category.attributes
        .filter((attribute) => !unitKeys.has(attribute.key))
        .map((attribute) => {
          const unit = category.attributes.find((other) => other.key === attribute.unitKey);
          return unit ? (
            <Stack key={attribute.key} direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
              {field(attribute)}
              {field(unit, 'Unit')}
            </Stack>
          ) : (
            field(attribute)
          );
        })}
    </>
  );
}
