import { Button } from '@fluentui/react-components';
import { useTranslation } from 'react-i18next';
import { Permissions as P, useCan, useCurrentUser } from '../../auth/CurrentUserContext';
import { AppLink } from '../../shared/components/AppLink';
import { ReviewPanel } from '../../shared/components/ReviewPanel';
import { useReviewStyles } from '../../shared/components/useReviewStyles';
import { formatDate, formatMoney, formatNumber } from '../../shared/utils/format';
import { addDays } from '../../shared/utils/week';
import { useConnectionStatus } from '../integrations/useConnectionStatus';
import { useReconciliation } from '../licensing/api';
import { attentionPhrases } from '../organizations/customerFactsText';
import { useCustomerAttention } from '../organizations/useCustomerFacts';
import { useSlaReport } from '../service/api';
import { useTimeEntries } from '../time/api';
import { useMargins } from './api';
import { losses, previousMonth } from './reviewMath';
import type { Dashboard } from './types';

interface Line { title: string; value: string; to?: string; attention?: boolean }

function download(lines: Line[], name: string) {
  const content = lines.map(line => [line.title, line.value].join(' · ').replace(/[\r\n\t]+/g, ' ')).join('\r\n');
  const address = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = address;
  a.download = 'Parasoll-' + name + '.txt';
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(address), 1000);
}

export function ManagementReview({ data }: { data: Dashboard }) {
  const { t } = useTranslation();
  const user = useCurrentUser();
  return <ReviewPanel title={t('review.manager')}>
    <Snapshot key={JSON.stringify([user.id, user.permissions, data.asOf])} data={data} />
  </ReviewPanel>;
}

function Snapshot({ data }: { data: Dashboard }) {
  const { t } = useTranslation();
  const user = useCurrentUser();
  const s = useReviewStyles();
  const service = useCan(P.serviceRead);
  const time = useCan(P.timeRead);
  const cost = useCan(P.financeCostRead);
  const money = useCan(P.financeRead);
  const licenses = useCan(P.licensingRead);
  const contracts = useCan(P.contractsRead);
  const billing = useCan(P.billingRead);
  const jobs = useCan(P.integrationsManage);
  const to = data.asOf;
  const from = addDays(to, -6);
  const month = previousMonth(to);
  const period = to.slice(0, 7);
  const week = useTimeEntries({ from, to }, time);
  const attention = useCustomerAttention(false);
  const margins = useMargins(cost && money ? month : '', 1);
  const sla = useSlaReport(service ? period : '');
  const reconcile = useReconciliation(month, licenses && cost);
  const connections = useConnectionStatus(user.id, JSON.stringify([...user.permissions].sort()), jobs);
  const unknown = t('brief.unknown');
  const loading = t('common.loading');
  const lines: Line[] = [{ title: t('review.manager'), value: formatDate(to) }];
  if (time) {
    const value = week.isSuccess && week.latest?.summary;
    lines.push({ title: t('review.week') + ' · ' + formatDate(from) + ' – ' + formatDate(to),
      value: week.isPending ? loading : !value ? unknown : t('review.hours', { total: formatNumber(value.hours),
        billable: formatNumber(value.billableHours), rest: formatNumber(value.hours - value.billableHours) }), to: '/time/entries' });
  }
  if (money) lines.push({ title: 'MRR', value: data.recurring.mrr == null ? unknown : formatMoney(data.recurring.mrr) });
  if (billing) lines.push({ title: t('myDay.kpi.overdue'), value: String(data.invoices.overdueCount),
    to: '/billing/invoices?overdue=true', attention: data.invoices.overdueCount > 0 });
  if (service) {
    const rows = sla.isSuccess ? sla.data.organizations : null;
    const count = rows?.reduce((sum, item) => sum + item.openOverdue, 0);
    lines.push({ title: t('review.offline'), value: data.service.devicesOffline + ' / ' + data.service.devices,
      attention: data.service.devicesOffline > 0 },
    { title: t('brief.critical'), value: String(data.service.criticalAlerts), to: '/alerts?severity=critical', attention: data.service.criticalAlerts > 0 },
    { title: 'SLA · ' + period, to: '/service/sla?period=' + period, attention: Boolean(count),
      value: sla.isPending ? loading : count == null ? unknown : t('review.sla', { n: count }) });
    for (const row of (rows ?? []).filter(r => r.openOverdue > 0).sort((a, b) => b.openOverdue - a.openOverdue).slice(0, 5)) {
      lines.push({ title: row.organizationName, value: t('review.sla', { n: row.openOverdue }), to: '/tickets?customer=' + row.organizationId });
    }
  }
  if (licenses) {
    lines.push({ title: t('dashboard.renewingSoon'), value: String(data.licenses.renewingSoon), to: '/licenses?renewing=true' },
      { title: t('dashboard.cancellationWindow'), value: String(data.licenses.cancellationWindowOpen), to: '/licenses?window=true' },
      { title: t('dashboard.notBilled'), value: String(data.licenses.notBilled), to: '/licenses?notBilled=true', attention: data.licenses.notBilled > 0 });
    if (cost) {
      const rows = reconcile.isSuccess && reconcile.data.lines > 0 ? reconcile.data.rows : null;
      const mismatches = rows?.filter(r => r.microsoftQuantity != null && r.billedQuantity != null && r.microsoftQuantity !== r.billedQuantity);
      const unverified = rows?.filter(r => r.microsoftQuantity == null || r.billedQuantity == null);
      lines.push({ title: t('review.compare') + ' · ' + month, to: '/licenses?view=reconciliation',
        value: reconcile.isPending ? loading : !mismatches ? unknown : t('review.counts', { n: mismatches.length, rest: unverified?.length }),
        attention: Boolean(mismatches?.length || unverified?.length) });
    }
  }
  if (contracts) {
    lines.push({ title: t('review.renew'), value: String(data.renewalsTotal), to: '/contracts' });
    for (const item of data.renewals.slice(0, 5)) lines.push({
      title: item.organization + ' · ' + item.number, to: '/contracts/' + item.contractId,
      value: formatDate(item.endDate) + (item.noticeDeadline ? ' · ' + t('review.notice', { date: formatDate(item.noticeDeadline) }) : ''),
      attention: Boolean(item.noticeDeadline && item.noticeDeadline <= addDays(to, 7)) });
  }
  const customers = attention.isSuccess ? attention.data : null;
  lines.push({ title: t('customerFacts.attentionTitleBare'), to: '/organizations',
    value: attention.isPending ? loading : !customers ? unknown : String(customers.total) });
  for (const item of customers?.items.slice(0, 5) ?? []) lines.push({
    title: item.organization.name, value: attentionPhrases(item.facts, customers!.asOf, t).join(' · '), to: '/organizations/' + item.organization.id });
  if (money && cost) {
    const risk = margins.isSuccess ? losses(margins.data.rows) : null;
    lines.push({ title: t('review.losses') + ' · ' + month, to: '/reports/margins', attention: Boolean(risk?.known.length),
      value: margins.isPending ? loading : !risk || !margins.data?.rows.length ? unknown :
        t('review.loss', { n: risk.known.length, amount: formatMoney(risk.total), rest: risk.incomplete }) });
    for (const item of risk?.known.slice(0, 5) ?? []) lines.push({
      title: item.organizationName, value: formatMoney(item.margin), to: '/organizations/' + item.organizationId });
  }
  if (jobs) {
    const view = connections.isSuccess ? connections.data : null;
    lines.push({ title: t('review.gaps'), value: connections.isPending ? loading :
      !view || view.status === 'Unavailable' ? unknown : String(view.gaps.length), to: '/connections', attention: view?.status !== 'Ready' });
  }
  return <>
    <span className={s.note}>{t('review.scope')}</span>
    {lines.map((line, index) => <div className={s.row} key={index}>
      {line.to ? <AppLink to={line.to}>{line.title}</AppLink> : <strong>{line.title}</strong>}
      <span className={line.attention ? s.warning : s.value}>{line.value}</span>
    </div>)}
    <Button disabled={lines.some(row => row.value === loading)}
      onClick={() => download([...lines, { title: 'Parasoll', value: t('review.scope') }], to)}>{t('review.download')}</Button>
  </>;
}
