export type Dimension = 'mass' | 'volume' | 'length';
export interface Unit {
  readonly dimension: Dimension;
  readonly label: string;
  /** Size in the dimension's base unit (g, ml, mm). */
  readonly factor: number;
}
/** Every unit by id (`g`, `l`, `in`, ...). */
export declare const UNITS: Readonly<Record<string, Unit>>;
/** The ids of the units of one dimension. */
export declare function unitsOf(dimension: Dimension): string[];
/** `value` in unit `from`, expressed in `to`. Throws on an unknown unit or across dimensions. */
export declare function convert(value: number, from: string, to: string): number;
