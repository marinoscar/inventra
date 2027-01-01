// The API's side of the category registry (`@app/shared` CATEGORIES): the zod
// schema of a definition, upgrades of stored attributes, and extra details.
import { BadRequestException } from '@nestjs/common';
import {
  ATTRIBUTE_TEXT_MAX,
  CATEGORIES,
  EXTRA_DETAIL_LIMITS,
  type AttributeDefinition,
  type Attributes,
  type CategoryDefinition,
} from '@app/shared';
import { z } from 'zod';

/** A category id, or a definition itself. */
export type CategoryRef = string | CategoryDefinition;

/** What a product stores: the attributes and the category version they follow. */
export interface VersionedAttributes {
  categoryVersion: number;
  attributes: Attributes;
}

export function getCategory(id: string): CategoryDefinition | undefined {
  return CATEGORIES.find((definition) => definition.id === id);
}

function valueSchema(attribute: AttributeDefinition): z.ZodType {
  switch (attribute.type) {
    case 'text':
      return z.string().trim().min(1).max(ATTRIBUTE_TEXT_MAX);
    case 'number':
      return z.number().min(0).max(1_000_000_000);
    case 'boolean':
      return z.boolean();
    case 'choice':
      return z.enum([...(attribute.choices ?? [])] as [string, ...string[]]);
  }
}

/**
 * The zod schema of one definition's attributes. Unknown keys are refused; `null`
 * means "no value" and is dropped from the result.
 */
export function attributesSchema(definition: CategoryDefinition) {
  const shape = Object.fromEntries(
    definition.attributes.map((attribute) => {
      const value = valueSchema(attribute);
      return [attribute.key, attribute.required ? value : value.nullish()];
    }),
  );
  return z
    .strictObject(shape)
    .transform((values) => Object.fromEntries(Object.entries(values).filter(([, value]) => value != null)) as Attributes)
    .superRefine((values, context) => {
      // A picked-unit number means nothing without its unit.
      for (const { key, unitKey } of definition.attributes) {
        if (unitKey && key in values && !(unitKey in values)) {
          context.addIssue({ code: 'custom', path: [unitKey], message: 'Choose a unit' });
        }
      }
    });
}

/** An item's extra `{ label, value }` pairs: searchable text that no rule depends on. */
export const extraDetailsSchema = z
  .array(
    z.strictObject({
      label: z.string().trim().min(1).max(EXTRA_DETAIL_LIMITS.label),
      value: z.string().trim().min(1).max(EXTRA_DETAIL_LIMITS.value),
    }),
  )
  .max(EXTRA_DETAIL_LIMITS.count);

/** Stored attributes of version `fromVersion`, brought to the definition's version. Does not validate. */
export function upgradeAttributes(definition: CategoryDefinition, fromVersion: number, attributes: Attributes): Attributes {
  let upgraded = attributes;
  for (let version = fromVersion + 1; version <= definition.version; version += 1) {
    const upgrade = definition.upgrades?.[version];
    if (!upgrade) throw new Error(`Category "${definition.id}" has no upgrade to version ${version}.`);
    upgraded = upgrade({ ...upgraded });
  }
  return upgraded;
}

/**
 * For reading a stored record: applies upgrades in memory and never refuses it.
 * A category or version this build does not know is returned as stored.
 */
export function readAttributes(category: CategoryRef, storedVersion: number, attributes: Attributes): VersionedAttributes {
  const definition = typeof category === 'string' ? getCategory(category) : category;
  if (!definition || storedVersion >= definition.version) return { categoryVersion: storedVersion, attributes };
  return { categoryVersion: definition.version, attributes: upgradeAttributes(definition, storedVersion, attributes) };
}

/** A 400 in the shape of the platform's validation errors: `details.issues` with the field's path. */
function refuse(issues: Array<{ path: string; message: string }>): BadRequestException {
  const fields = issues.map((issue) => issue.path).join(', ');
  return new BadRequestException({ message: `Validation failed: ${fields}`, details: { issues } });
}

/**
 * For writing: returns the attributes to store and their version, or throws a 400
 * that names the field (`categoryId`, `attributes.<key>`). Pass `fromVersion` when
 * the attributes are of an older version, such as a stored record being saved
 * again; they are upgraded first.
 */
export function validateAttributes(category: CategoryRef, attributes: unknown, fromVersion?: number): VersionedAttributes {
  const definition = typeof category === 'string' ? getCategory(category) : category;
  if (!definition) throw refuse([{ path: 'categoryId', message: 'Unknown category' }]);
  if (fromVersion !== undefined && (fromVersion < 1 || fromVersion > definition.version)) {
    throw refuse([{ path: 'categoryVersion', message: 'Unknown category version' }]);
  }

  let input = attributes ?? {};
  if (fromVersion !== undefined && typeof input === 'object' && !Array.isArray(input)) {
    input = upgradeAttributes(definition, fromVersion, input as Attributes);
  }
  const result = attributesSchema(definition).safeParse(input);
  if (!result.success) {
    throw refuse(
      result.error.issues.flatMap((issue) =>
        // zod reports unknown keys on the object; name each one instead.
        issue.code === 'unrecognized_keys'
          ? issue.keys.map((key) => ({ path: `attributes.${key}`, message: 'Not an attribute of this category' }))
          : [{ path: ['attributes', ...issue.path].join('.'), message: issue.message }],
      ),
    );
  }
  return { categoryVersion: definition.version, attributes: result.data };
}

/**
 * The category fields a product stores. With no category there is nothing to
 * check an attribute against, so every attribute is refused (`null` means "no value").
 */
export function productAttributes(categoryId: string | null, attributes: unknown, fromVersion?: number) {
  if (categoryId !== null) return validateAttributes(categoryId, attributes, fromVersion);
  const keys = Object.entries((attributes ?? {}) as Attributes).flatMap(([key, value]) => (value == null ? [] : [key]));
  if (keys.length > 0) throw refuse(keys.map((key) => ({ path: `attributes.${key}`, message: 'Choose a category first' })));
  return { categoryVersion: null, attributes: {} as Attributes };
}
