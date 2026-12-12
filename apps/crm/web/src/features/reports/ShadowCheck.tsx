import { useState } from 'react';
import { Field, Input, Select } from '@fluentui/react-components';
import { useTranslation } from 'react-i18next';
import { ReviewPanel } from '../../shared/components/ReviewPanel';
import { useReviewStyles } from '../../shared/components/useReviewStyles';
import { formatDate, formatMoney } from '../../shared/utils/format';
import { shadowDifference } from './reviewMath';
import type { MarginReport } from './types';

export function ShadowCheck({ report }: { report: MarginReport }) {
  const { t } = useTranslation();
  const s = useReviewStyles();
  const [customer, setCustomer] = useState('');
  const [values, setValues] = useState<Record<string, string>>({});
  const rows = report.rows.filter(r => r.revenue != null).sort((a, b) => a.organizationName.localeCompare(b.organizationName));
  const revenue = customer ? rows.find(row => row.organizationId === customer)?.revenue : report.revenue;
  const value = values[customer] ?? '';
  const difference = revenue === undefined ? null : shadowDifference(value, revenue);
  const compared = rows.map(row => shadowDifference(values[row.organizationId] ?? '', row.revenue!)).filter(n => typeof n === 'number');
  return <ReviewPanel title={t('review.shadow') + ' · ' + formatDate(report.periodStart) + ' – ' + formatDate(report.periodEnd)}>
    <span>{t('review.shadowHint')}</span>
    <div className={s.row}>
      <Field label={t('brief.customer')} style={{ flex: '1 1 220px' }}>
        <Select value={customer} onChange={(_, v) => setCustomer(v.value)}>
          <option value="">{t('review.all')}</option>
          {rows.map(row => <option key={row.organizationId} value={row.organizationId}>{row.organizationName}</option>)}
        </Select>
      </Field>
      <strong>CRM · {revenue == null ? t('brief.unknown') : formatMoney(revenue)}</strong>
      <Field label={t('review.exVat')} validationMessage={difference === 'invalid' ? t('review.invalid') : undefined}>
        <Input autoComplete="off" maxLength={20} inputMode="decimal" value={value} onChange={(_, v) => setValues({ ...values, [customer]: v.value })} />
      </Field>
      <span role="status" className={difference ? s.warning : s.value}>
        {typeof difference !== 'number' ? '' : difference === 0 ? t('weekCheck.equal') : 'CRM − Go · ' + formatMoney(difference)}
      </span>
    </div>
    <span>{t('review.compared', { n: compared.length, total: rows.length, issues: compared.filter(n => n !== 0).length })}</span>
  </ReviewPanel>;
}
