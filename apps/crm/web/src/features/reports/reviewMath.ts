import { addDays } from '../../shared/utils/week';
import type { CustomerMarginRow } from './types';

export function previousMonth(date: string) {
  return addDays(date.slice(0, 7) + '-01', -1).slice(0, 7);
}

export function losses(rows: CustomerMarginRow[]) {
  const known = rows.filter(row => !row.costIncomplete && row.margin != null && row.margin < 0 && (row.revenue ?? 0) > 0)
    .sort((a, b) => a.margin! - b.margin!);
  return { known, total: known.reduce((sum, row) => sum + Math.round(row.margin! * 100), 0) / 100,
    incomplete: rows.filter(row => row.costIncomplete || row.margin == null || !(row.revenue && row.revenue > 0)).length };
}

// Compare signed NOK amounts in øre, without converting an empty field into a zero.
export function shadowDifference(text: string, revenue: number) {
  const clean = text.trim();
  if (!clean) return null;
  if (!/^-?(?:\d{1,12}|\d{1,3}(?:[ \u00a0\u202f]\d{3}){1,3})(?:[.,]\d{1,2})?$/.test(clean) ||
      !Number.isFinite(revenue)) return 'invalid' as const;
  const amount = Number(clean.replace(/\s/g, '').replace(',', '.'));
  return (Math.round(revenue * 100) - Math.round(amount * 100)) / 100;
}
