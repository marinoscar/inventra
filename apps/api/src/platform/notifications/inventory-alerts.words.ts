/** What both inventory alerts say, in the bell and in the email. */
export interface InventoryAlertData {
  /** At most five. */
  names: string[];
  /** How many more there are. */
  more: number;
  /** The configured days before expiry. */
  days: number;
}

export const listNames = ({ names, more }: InventoryAlertData): string => `${names.join(', ')}${more > 0 ? ` and ${more} more` : ''}`;

/** Inventory, filtered to what is due. One day more than asked: that list counts in UTC. */
export const expiringLink = ({ days }: Pick<InventoryAlertData, 'days'>): string => `/inventory?expiringWithinDays=${days + 1}`;
export const LOW_LINK = '/inventory?low=true';
