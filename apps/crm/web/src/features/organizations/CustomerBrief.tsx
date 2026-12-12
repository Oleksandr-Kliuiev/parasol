import { Button } from '@fluentui/react-components';
import { useTranslation } from 'react-i18next';
import { Permissions as P, useCan, useCurrentUser } from '../../auth/CurrentUserContext';
import { AppLink } from '../../shared/components/AppLink';
import { ReviewPanel } from '../../shared/components/ReviewPanel';
import { useReviewStyles } from '../../shared/components/useReviewStyles';
import { formatDate, formatMoney, formatNumber, todayIso } from '../../shared/utils/format';
import { addDays } from '../../shared/utils/week';
import { useBackupOverview } from '../backup/api';
import { useLicenseUsage } from '../licensing/api';
import { useMargins } from '../reports/api';
import { previousMonth } from '../reports/reviewMath';
import { alertsFreshness } from '../service/alerts/alertReads';
import { useDevices, useServiceSummary, useSlaReport } from '../service/api';
import { useTimeEntries } from '../time/api';

export function CustomerBrief({ id }: { id: string }) {
  const { t } = useTranslation();
  const s = useReviewStyles();
  const user = useCurrentUser();
  const tabs = ['history', 'documents'];
  if (useCan(P.activitiesRead)) tabs.push('activities', 'mail');
  if (useCan(P.contractsRead)) tabs.push('contracts');
  if (useCan(P.billingRead)) tabs.push('invoices');
  const service = useCan(P.serviceRead);
  const time = useCan(P.timeRead);
  const licenses = useCan(P.licensingRead);
  const cost = useCan(P.financeCostRead);
  return <ReviewPanel key={JSON.stringify([user.id, user.permissions, id])} title={t('review.customer')}>
    <div className={s.row}>{tabs.map(tab =>
      <AppLink key={tab} to={'/organizations/' + id + '?tab=' + tab}>{t('organizations.tabs.' + tab)}</AppLink>)}</div>
    {service && <Service id={id} />}
    {licenses && <Licenses id={id} />}
    {time && <Week id={id} />}
    {cost && <Margin id={id} />}
  </ReviewPanel>;
}

function Service({ id }: { id: string }) {
  const user = useCurrentUser();
  const { t } = useTranslation();
  const s = useReviewStyles();
  const scope = { owner: JSON.stringify([user.id, user.permissions]), revision: 0 };
  const summary = useServiceSummary(id, scope);
  const devices = useDevices(id, scope);
  const backup = useBackupOverview(id, scope);
  const period = todayIso().slice(0, 7);
  const sla = useSlaReport(period, id);
  const data = summary.isSuccess ? summary.data : null;
  const states = data?.reads ?? [];
  const current = (source: string) => alertsFreshness(states.filter(row => row.source === source)) === 'complete';
  const stale = t('brief.stale');
  const pending = t('common.loading');
  const missed = devices.items.filter(row => !row.online && !row.removedAt && row.lastSeenAt &&
    row.lastSeenAt.slice(0, 10) <= addDays(todayIso(), -7));
  const status = sla.isSuccess ? sla.data.organizations.find(row => row.organizationId === id) : null;
  const b = backup.isSuccess && backup.data.organizationId === id ? backup.data : null;
  const ok = b && alertsFreshness([b.read]) === 'complete';
  return <>
    <div className={s.row}>
      <AppLink to={'/tickets?customer=' + id}>{t('review.tickets')}</AppLink>
      {summary.isPending ? pending : current('tickets') ? data?.openTickets : stale}
      <AppLink to={'/alerts?customer=' + id}>{t('brief.critical')}</AppLink>
      {summary.isPending ? pending : current('alerts') ? data?.criticalAlerts : stale}
      <AppLink to={'/service/sla?period=' + period}>SLA · {period}</AppLink>
      {sla.isPending ? pending : status && current('tickets') && status.policyName
        ? t('review.sla', { n: status.openOverdue }) : t('brief.unknown')}
    </div>
    <div className={s.row}>
      <AppLink to={'/organizations/' + id + '?tab=drift'}>{t('review.protection')}</AppLink>
      {summary.isPending || devices.checking ? pending : !current('devices') || !devices.available ? stale : <>
        {t('review.idle', { n: missed.length, shown: devices.items.length, total: devices.total ?? '—' })}
        {missed.slice(0, 5).map(row => <span key={row.id} className={s.warning}>{row.machineName} · {formatDate(row.lastSeenAt)}</span>)}
        {devices.hasNextPage && <Button size="small" disabled={devices.isFetchingNextPage}
          onClick={() => void devices.fetchNextPage()}>{t('review.more')}</Button>}
      </>}
    </div>
    <div className={s.row}>
      <AppLink to={'/organizations/' + id + '?tab=backup'}>{t('organizations.tabs.backup')}</AppLink>
      {backup.isPending ? pending : !ok || !b.services.length ? stale : b.services.map(row =>
        <span key={row.service} className={row.failed + row.late + row.notInBackup + row.paused > 0 ? s.warning : undefined}>
          {row.service} · {t('review.protected', { n: row.ok, total: row.total })}
        </span>)}
    </div>
  </>;
}

function Licenses({ id }: { id: string }) {
  const { t } = useTranslation();
  const s = useReviewStyles();
  const usage = useLicenseUsage(id, false);
  const rows = usage.data?.filter(item => item.organizationId === id);
  return <div className={s.row}>
    <AppLink to={'/organizations/' + id + '?tab=licenses'}>{t('brief.licenses')}</AppLink>
    {usage.isPending ? t('common.loading') : usage.isError || !rows?.length ? t('brief.unknown') :
      t('review.seats', { n: rows.reduce((n, row) => n + row.assigned, 0), total: rows.reduce((n, row) => n + row.purchased, 0),
        date: formatDate(rows.map(row => row.snapshotDate).sort()[0]) })}
  </div>;
}

function Week({ id }: { id: string }) {
  const { t } = useTranslation();
  const s = useReviewStyles();
  const to = todayIso();
  const week = useTimeEntries({ organizationId: id, from: addDays(to, -6), to });
  const stats = week.isSuccess && week.latest?.summary;
  return <div className={s.row}>
    <strong>{t('review.week')}</strong>
    {week.isPending ? t('common.loading') : stats ? t('review.hours', { total: formatNumber(stats.hours),
      billable: formatNumber(stats.billableHours), rest: formatNumber(stats.hours - stats.billableHours) }) : t('brief.unknown')}
  </div>;
}

function Margin({ id }: { id: string }) {
  const { t } = useTranslation();
  const s = useReviewStyles();
  const month = previousMonth(todayIso());
  const report = useMargins(month, 1, id);
  const row = report.isSuccess && report.data.rows.find(item => item.organizationId === id);
  return <div className={s.row}>
    <AppLink to="/reports/margins">{t('brief.margins')} · {month}</AppLink>
    {report.isPending ? t('common.loading') : !row || row.margin == null ? t('brief.unknown') :
      row.costIncomplete ? t('review.incomplete') : <span className={row.margin < 0 ? s.warning : s.value}>{formatMoney(row.margin)}</span>}
  </div>;
}
