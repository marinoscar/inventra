export type AttributeType = 'text' | 'number' | 'choice' | 'boolean';
export interface AttributeDefinition {
  readonly key: string;
  readonly label: string;
  readonly type: AttributeType;
  /** The fixed unit of a number, such as `W`. */
  readonly unit?: string;
  /** For a number whose unit is picked: the key of the choice attribute that holds it. */
  readonly unitKey?: string;
  /** The values a `choice` allows. */
  readonly choices?: readonly string[];
  readonly required?: boolean;
}
export type AttributeValue = string | number | boolean;
export type Attributes = Record<string, AttributeValue>;
export interface CategoryDefinition {
  readonly id: string;
  readonly version: number;
  readonly label: string;
  /** A name the web app maps to its icon. */
  readonly icon: string;
  /** How an item of this category is usually tracked. */
  readonly trackedAs: 'stock' | 'asset';
  /** Whether its stock usually has an expiry date. */
  readonly expires: boolean;
  readonly attributes: readonly AttributeDefinition[];
  /** `upgrades[v]` turns attributes of version `v - 1` into version `v`. */
  readonly upgrades?: Readonly<Record<number, (old: Attributes) => Attributes>>;
}
/** The current definition of every category. */
export declare const CATEGORIES: readonly CategoryDefinition[];
/** The longest text an attribute holds. */
export declare const ATTRIBUTE_TEXT_MAX: number;
/** Limits of an item's extra `{ label, value }` pairs. */
export declare const EXTRA_DETAIL_LIMITS: { readonly count: number; readonly label: number; readonly value: number };
