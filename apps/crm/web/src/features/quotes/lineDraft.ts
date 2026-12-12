import type { QuoteLine, QuoteLineRecurrence } from './types';

/** A line while it is being edited: amounts stay strings so a half-typed number is not thrown away. */
export interface LineDraft {
  key: string;
  product: { id: string; sku: string; name: string } | null;
  productId: string | null;
  sku: string | null;
  name: string;
  description: string;
  quantity: string;
  unitPrice: string;
  discountPct: string;
  recurrence: QuoteLineRecurrence;
  vatRate: number | null;
}

export function emptyLine(): LineDraft {
  return {
    key: crypto.randomUUID(),
    product: null,
    productId: null,
    sku: null,
    name: '',
    description: '',
    quantity: '1',
    unitPrice: '',
    discountPct: '0',
    recurrence: 'Monthly',
    vatRate: null,
  };
}

export function toDraft(line: QuoteLine): LineDraft {
  return {
    key: line.id,
    product: line.productId ? { id: line.productId, sku: line.sku ?? '', name: line.name } : null,
    productId: line.productId,
    sku: line.sku,
    name: line.name,
    description: line.description ?? '',
    quantity: String(line.quantity),
    unitPrice: line.unitPrice === undefined ? '' : String(line.unitPrice),
    discountPct: String(line.discountPct),
    recurrence: line.recurrence,
    vatRate: line.vatRate,
  };
}

/** A product line without its own price: the server prices it from the price list when the quote is saved. */
export const pricedOnSave = (line: LineDraft) => Boolean(line.productId) && line.unitPrice.trim() === '';

// Keep the manual-price grammar unambiguous and within the SQL scale.
export function quoteNumber(raw: string) {
  const text = raw.trim();
  if (!/^(?:\d+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)(?:[,.]\d{1,2})?$/.test(text)) return NaN;
  return Number(text.replace(/\s/g, '').replace(',', '.'));
}

export const usedLine = (line: LineDraft) => Boolean(line.name || line.productId || line.description ||
  line.quantity !== '1' || line.unitPrice || line.discountPct !== '0' || line.recurrence !== 'Monthly' || line.vatRate != null);

export function lineIssue(line: LineDraft) {
  if (!usedLine(line)) return;
  if (!line.name.trim()) return 'lineName';
  const quantity = quoteNumber(line.quantity);
  if (!(quantity > 0 && quantity <= 100000)) return 'quantity';
  if (!pricedOnSave(line) && !(quoteNumber(line.unitPrice) <= 100000000)) return 'unitPrice';
  if (!(quoteNumber(line.discountPct) <= 100)) return 'discount';
}

export function lineAmount(line: LineDraft): number {
  if (!usedLine(line) || lineIssue(line) || pricedOnSave(line)) return 0;
  // Hundredths of units, cents and basis points. Round each line half up, as on the server.
  const scaled = (s: string) => BigInt(Math.round(quoteNumber(s) * 100));
  const product = scaled(line.quantity) * scaled(line.unitPrice) * (10000n - scaled(line.discountPct));
  return Number((product + 500000n) / 1000000n) / 100;
}
