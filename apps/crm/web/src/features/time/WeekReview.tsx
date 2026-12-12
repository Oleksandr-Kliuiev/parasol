import { useState } from 'react';
import { Button, Field, Input } from '@fluentui/react-components';
import { useTranslation } from 'react-i18next';
import { ReviewPanel } from '../../shared/components/ReviewPanel';
import { useReviewStyles } from '../../shared/components/useReviewStyles';
import { formatDate, formatNumber } from '../../shared/utils/format';
import { systemName } from '../integrations/labels';
import type { WeekRecordings } from './timeRecordings';
import type { TimeEntry } from './types';
import { dayMinutes, minuteDifference, statusForReview } from './weekCheck';

interface Props {
  days: string[];
  today: string;
  items: TimeEntry[];
  recordings: WeekRecordings;
  showDay: (day: string) => void;
  locate: (id: string) => void;
}

export function WeekReview({ days, today, items, recordings, showDay, locate }: Props) {
  const { t } = useTranslation();
  const s = useReviewStyles();
  const [totals, setTotals] = useState<Record<string, string>>({});
  const [goal, setGoal] = useState('');
  const table = days.map((day, index) => {
    const entries = items.filter(entry => entry.workDate === day);
    const hours = dayMinutes(entries) / 60;
    const diff = minuteDifference(totals[day] ?? '', hours);
    const target = minuteDifference(goal, hours);
    const expected = day <= today && index < 5;
    return { day, hours, diff, expected, target, empty: !entries.length && expected };
  });
  const actions = [recordings.go, recordings.atera].flatMap(provider => {
    if (provider.failed || provider.loading) return [];
    return items.flatMap(entry => {
      const row = provider.rows.get(entry.id);
      const state = row && statusForReview(row);
      return state ? [{ entry, state, system: provider.system }] : [];
    });
  });
  const missing = table.filter(row => row.empty).length;
  return <ReviewPanel title={t('weekCheck.title') + (missing ? ' · ' + t('weekCheck.empty', { n: missing }) : '')}>
    <div className={s.row}>
      <Field label={t('weekCheck.goal')} validationMessage={minuteDifference(goal, 0) === 'invalid' ? t('weekCheck.invalid') : undefined}>
        <Input value={goal} placeholder="7:30" size="small" style={{ width: 115 }} maxLength={12} onChange={(_, v) => setGoal(v.value)} />
      </Field>
      <span className={s.note}>{t('weekCheck.explain')}</span>
    </div>
    <div>{t('weekCheck.totals')}</div>
    {table.map(({ day, hours, diff, target, expected, empty }) => <div key={day} className={s.row}>
      <Button size="small" onClick={() => showDay(day)}>{formatDate(day)}</Button>
      <span className={s.value}>CRM · {formatNumber(hours)} {t('contracts.hoursShort')}</span>
      {expected && typeof target === 'number' && target < 0
        ? <span className={s.warning}>{t('weekCheck.short', { n: -target })}</span>
        : empty && <span className={s.note}>{t('weekCheck.none')}</span>}
      <Input size="small" style={{ width: 126 }} aria-label={'PowerOffice ' + formatDate(day)} placeholder="PowerOffice"
        maxLength={12} value={totals[day] ?? ''} onChange={(_, v) => setTotals({ ...totals, [day]: v.value })} />
      <span aria-live="polite" className={diff ? s.warning : s.note}>
        {diff === null ? '' : diff === 'invalid' ? t('weekCheck.invalid') :
          diff ? t('weekCheck.diff', { n: (diff > 0 ? '+' : '') + diff }) : t('weekCheck.equal')}
      </span>
    </div>)}
    <div className={s.row}>
      {t('weekCheck.compared', { n: table.filter(row => typeof row.diff === 'number').length })}
      <Button size="small" onClick={() => setTotals({})}>{t('weekCheck.clear')}</Button>
    </div>
    {actions.length > 0 && <>
      <strong>{t('weekCheck.queue')}</strong>
      {actions.map(({ entry, state, system }) => <div className={s.row} key={system + entry.id}>
        <span className={state === 'check' ? s.warning : s.value}>{systemName(t, system)} · {t('weekCheck.' + state)}</span>
        <span>{formatDate(entry.workDate)} · {entry.organizationName} · {formatNumber(entry.hours)} {t('contracts.hoursShort')}</span>
        <Button size="small" onClick={() => locate(entry.id)}>{t('weekCheck.open')}</Button>
      </div>)}
    </>}
  </ReviewPanel>;
}
