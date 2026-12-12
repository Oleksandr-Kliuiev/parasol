import { useState } from 'react';
import { Field, Input } from '@fluentui/react-components';
import { useTranslation } from 'react-i18next';
import { Permissions as P, useCurrentUser } from '../../auth/CurrentUserContext';
import { AppLink } from '../../shared/components/AppLink';
import { ReviewPanel } from '../../shared/components/ReviewPanel';
import { useReviewStyles } from '../../shared/components/useReviewStyles';
import { formatDate, formatNumber, todayIso } from '../../shared/utils/format';
import { useCachedQueryData } from '../../shared/utils/useCachedQueryData';
import { addDays, startOfWeek } from '../../shared/utils/week';
import type { TaskSummary } from '../activities/MyTasksPanel';
import type { Activity } from '../activities/types';
import { DraftAssistant } from '../assistant/DraftAssistant';
import { CustomerShortcuts } from '../organizations/CustomerShortcuts';
import { alertsFreshness } from '../service/alerts/alertReads';
import { useTicketQueue, useServiceReads } from '../service/tickets/api';
import { timeKeys } from '../time/api';
import type { TimeEntryPage } from '../time/types';
import { CriticalRule } from './CriticalRule';
import { useUrgentAlertsAnswer } from './urgentAlerts';
import { workIntent } from './workIntent';

export function WorkBrief({ summary }: { summary?: TaskSummary }) {
  const user = useCurrentUser();
  const { t } = useTranslation();
  const scope = JSON.stringify([...user.permissions].sort());
  return <ReviewPanel title={t('brief.title')}>
    <Review key={user.id + scope} scope={scope}
      summary={summary?.employeeId === user.id && summary.permissionsKey === scope ? summary : undefined} />
  </ReviewPanel>;
}

function Review({ scope, summary }: { scope: string; summary?: TaskSummary }) {
  const user = useCurrentUser();
  const { t } = useTranslation();
  const s = useReviewStyles();
  const [text, setText] = useState('');
  const intent = workIntent(text, user.permissions);
  const can = (permission: string) => user.permissions.includes(permission);
  const tasks = useCachedQueryData<{ page: { items: Activity[] } }>(['activities', 'personal', user.id, scope, '']);
  const open = can(P.activitiesRead) && summary && !summary.failed && summary.total !== null ? tasks?.page.items : undefined;
  const alerts = useUrgentAlertsAnswer(user.id, scope);
  const sources = alerts.data && alertsFreshness(alerts.data.reads);
  const monday = startOfWeek(todayIso());
  const time = useCachedQueryData<TimeEntryPage>([...timeKeys.entries({ from: monday, to: addDays(monday, 6), mine: true }), 'all']);
  const today = time?.items.filter(e => e.workDate === todayIso());
  const hours = today?.reduce((sum, entry) => sum + entry.hours, 0);
  const context: string[] = [formatDate(todayIso())];
  if (can(P.timeOwn) && hours !== undefined) context.push(t('brief.hours') + ' · ' + formatNumber(hours));
  if (open) context.push(t('brief.tasks') + ' · ' + summary?.total, ...open.slice(0, 3).map(a =>
    (a.isOverdue ? t('portal.overdue') + ' · ' : '') + a.subject));
  if (can(P.serviceRead) && alerts.data && sources === 'complete') context.push(t('brief.critical') + ' · ' + alerts.data.critical,
    ...alerts.data.items.filter(a => a.severity === 'Critical').slice(0, 3).map(a => a.title));
  return <>
    <div className={s.row}>
      <Field label={t('brief.search')} hint={t('brief.example')} style={{ flex: '1 1 255px' }}>
        <Input maxLength={100} autoComplete="off" value={text} onChange={(_, v) => setText(v.value)} />
      </Field>
      {intent ? <AppLink to={intent.to}>{t('brief.' + intent.key)}</AppLink> : text.trim() && <span role="status">{t('brief.noMatch')}</span>}
    </div>
    {can(P.customersRead) && <CustomerShortcuts />}
    {can(P.timeOwn) && <div className={s.row}>
      <AppLink to="/time">{t('brief.hours')}</AppLink>
      <strong>{hours === undefined ? t('brief.unknown') : formatNumber(hours) + ' ' + t('contracts.hoursShort')}</strong>
      {today && (today.length === 0 ? t('weekCheck.none') :
        t('time.billableTotal', { hours: formatNumber(today.reduce((sum, e) => sum + (e.billable ? e.hours : 0), 0)) }))}
    </div>}
    {can(P.serviceRead) && <div className={s.row}>
      <AppLink to="/alerts?severity=critical">{t('brief.critical')}</AppLink>
      <strong>{alerts.data && sources !== 'notRead' ? alerts.data.critical : t('brief.unknown')}</strong>
      {sources !== 'complete' && <span className={s.warning}>{t('brief.stale')}</span>}
      {alerts.data?.items.filter(row => row.severity === 'Critical').slice(0, 3).map(row =>
        <AppLink key={row.id} to={'/alerts?alert=' + row.id}>{row.title}</AppLink>)}
    </div>}
    {can(P.activitiesRead) && <div className={s.row}>
      <AppLink to="/?section=tasks#my-day-tasks">{t('brief.tasks')}</AppLink>
      <strong>{open ? summary?.total : t('brief.unknown')}</strong>
      {open?.slice(0, 3).map(row => <span key={row.id}>
        {row.isOverdue && <span className={s.warning}>{t('portal.overdue')} · </span>}
        <AppLink to={'/?task=' + row.id}>{row.subject}</AppLink>
      </span>)}
    </div>}
    {can(P.serviceRead) && <ServiceBrief context={context} />}
    <CriticalRule />
  </>;
}

function ServiceBrief({ context }: { context: string[] }) {
  const { t } = useTranslation();
  const s = useReviewStyles();
  const queue = useTicketQueue({ openOnly: true, mine: true });
  const reads = useServiceReads();
  const fresh = !reads.isError && alertsFreshness(reads.data?.filter(row => row.source === 'tickets') ?? []) === 'complete';
  const items = queue.isError || queue.isPlaceholderData ? [] : queue.items.slice(0, 3);
  const count = (queue.isError ? null : queue.total) ?? t('brief.unknown');
  const lines = fresh ? [t('brief.tickets') + ' · ' + count, ...items.map(item => item.title)] : [t('brief.stale')];
  return <>
    <div className={s.row}>
      <AppLink to="/tickets?mine=1">{t('brief.tickets')}</AppLink>
      <strong>{count}</strong>
      {!fresh && <span className={s.warning}>{t('brief.stale')}</span>}
      {items.map(item => <AppLink key={item.id} to={'/tickets?mine=1&ticket=' + item.id}>#{item.externalId} · {item.title}</AppLink>)}
    </div>
    <span className={s.note}>{t('brief.scope')}</span>
    {!queue.isPending && !reads.isPending &&
      <DraftAssistant modes={['brief']} text={[...context, ...lines].join('\n').replace(/[\w.+-]+@[\w.-]+\.[a-z]+/gi, '[…]')} />}
  </>;
}
