import { describe, expect, it } from 'vitest';
import { emptyLine, lineAmount, lineIssue, pricedOnSave, quoteNumber } from './lineDraft';
import { emptyForm, requestOf } from './quoteForm';

describe('quote totals and submission', () => {
  it('ignores only untouched placeholders and rejects incomplete edits', () => {
    const form = emptyForm(null);
    expect(requestOf(form, null).lines).toEqual([]);
    for (const edit of [{ description: 'Details' }, { quantity: '2' }, { unitPrice: '300' }, { discountPct: '1' }, { recurrence: 'OneTime' as const }]) {
      const line = { ...emptyLine(), ...edit };
      expect(lineIssue(line)).toBe('lineName');
      expect(() => requestOf({ ...form, lines: [line] }, null)).toThrow();
    }
  });

  it('separates explicit zero, an unpriced manual line and catalog pricing', () => {
    const manual = { ...emptyLine(), name: 'Service' };
    expect(lineIssue(manual)).toBe('unitPrice');
    expect(lineIssue({ ...manual, unitPrice: '0' })).toBeUndefined();
    const product = { ...manual, productId: 'p' };
    expect(pricedOnSave(product)).toBe(true);
    expect(requestOf({ ...emptyForm(null), lines: [product] }, null).lines[0]?.unitPrice).toBeNull();
  });

  it.each(['1.250,00', '12 34', 'NaN', '1e3', '-1', '1.999', 'Infinity', '100000001'])('refuses %s before serialization', price => {
    const line = { ...emptyLine(), name: 'Item', unitPrice: price };
    expect(lineIssue(line)).toBe('unitPrice');
    expect(() => requestOf({ ...emptyForm(null), lines: [line] }, null)).toThrow();
  });

  it('handles both decimal separators and rounds per line', () => {
    expect(quoteNumber('1 250,00')).toBe(1250);
    expect(quoteNumber('1 250.50')).toBe(1250.50);
    expect(lineAmount({ ...emptyLine(), name: 'Work', quantity: '0.5', unitPrice: '2.01' })).toBe(1.01);
  });
});
