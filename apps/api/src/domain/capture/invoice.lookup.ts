/**
 * The seam for looking each line up on the web (#61): bind `INVOICE_LINE_LOOKUP`
 * and every line passes through it before it is saved for review. Unbound, a line
 * is what the document says.
 */
import type { ReadLine } from './invoice.map';

export const INVOICE_LINE_LOOKUP = Symbol('INVOICE_LINE_LOOKUP');

export interface InvoiceLineLookup {
  lookUp(line: ReadLine, context: { orgId: string; userId: string; jobId: string }): Promise<ReadLine>;
}
