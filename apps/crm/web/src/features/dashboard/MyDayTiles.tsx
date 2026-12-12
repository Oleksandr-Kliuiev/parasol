import { AlertUrgent20Regular, Clock20Regular, CalendarClock20Regular, Receipt20Regular, TaskListSquareLtr20Regular, Warning20Regular } from '@fluentui/react-icons';
import { Button } from '@fluentui/react-components';
import { useTranslation } from 'react-i18next';
import { Permissions, useCan, useCurrentUser } from '../../auth/CurrentUserContext';
import { KpiRow, KpiTile } from '../../shared/components/KpiTile';
import { formatMoney, formatNumber, todayIso } from '../../shared/utils/format';
import { addDays, startOfWeek } from '../../shared/utils/week';
import type { TaskSummary } from '../activities/MyTasksPanel';
import { useInvoices } from '../billing/api';
import { useReminders } from '../contracts/api';
import { useAllTimeEntries } from '../time/api';
import { alertsFreshness } from '../service/alerts/alertReads';
import { tileOrder, type MyDayProfile, type Tile } from './myDayProfile';
import { useUrgentAlertsAnswer } from './urgentAlerts';

/**
 * The task panel publishes its latest total, including later pages and refresh failures. The tiles add no reads.
 */
export function MyDayTiles({ profile, organizations, warnings, summary, registryFailed }: {
  summary?: TaskSummary; profile: MyDayProfile; organizations?: number | null; warnings?: number | null; registryFailed?: boolean;
}) {
  const { t } = useTranslation();
  const user = useCurrentUser();
  const permissionsKey = JSON.stringify([...user.permissions].sort());
  const canAlerts = useCan(Permissions.serviceRead);
  const canTasks = useCan(Permissions.activitiesRead);
  const canTime = useCan(Permissions.timeOwn);
  const canContracts = useCan(Permissions.contractsRead);
  const canBilling = useCan(Permissions.billingRead);
  const canMoney = useCan(Permissions.financeRead);
  const monday = startOfWeek(todayIso());

  const alerts = useUrgentAlertsAnswer(user.id, permissionsKey);
  const tasks = summary?.employeeId === user.id && summary.permissionsKey === permissionsKey ? summary : undefined;
  const week = useAllTimeEntries({ from: monday, to: addDays(monday, 6), mine: true }, canTime);
  const reminders = useReminders({ mine: true }, canContracts);
  const overdue = useInvoices({ overdueOnly: true, limit: 1 }, canBilling && profile === 'finance');

  const pending = t('myDay.loadingValue');
  // Zero critical alerts means something only once a source has been read; until then, and after a failed read, the tile says so.
  const alertsRead = alerts.data ? alertsFreshness(alerts.data.reads) : null;
  const alertsEnded = alerts.failed ? 'myDay.kpi.alertsFailed' : alertsRead === 'notRead' ? 'myDay.kpi.alertsNotRead' : null;
  const tiles: Record<Tile, React.ReactNode> = {
    alerts: canAlerts && (
      <KpiTile
        key="alerts"
        icon={<AlertUrgent20Regular />}
        label={t('myDay.kpi.alerts')}
        value={alertsEnded ? '—' : alerts.data ? formatNumber(alerts.data.critical) : pending}
        foot={alertsEnded ? t(alertsEnded) : alerts.data
          ? t(alertsRead === 'incomplete' ? 'myDay.kpi.alertsFootIncomplete' : alertsRead === 'late' ? 'myDay.kpi.alertsFootLate' : 'myDay.kpi.alertsFoot',
            { count: alerts.data.warning })
          : pending}
        to="?section=alerts#my-day-alerts"
      />
    ),
    tasks: canTasks && (
      <KpiTile
        key="tasks"
        tone="iris"
        icon={<TaskListSquareLtr20Regular />}
        label={t('myDay.kpi.tasks')}
        value={tasks?.failed ? '—' : tasks?.total != null ? formatNumber(tasks.total) : pending}
        foot={t(tasks?.failed ? 'portal.unavailable' : 'myDay.kpi.tasksFoot')}
        to="?section=tasks#my-day-tasks"
      />
    ),
    hours: canTime && (
      <KpiTile
        key="hours"
        tone="spruce"
        icon={<Clock20Regular />}
        label={t('myDay.kpi.hours')}
        value={week.isError ? '—' : week.data ? t('myDay.kpi.hoursValue', { hours: formatNumber(week.data.summary.hours) }) : pending}
        foot={week.isError ? <>{t('portal.unavailable')} <Button size="small" disabled={week.isFetching}
          onClick={() => void week.refetch()}>{t('common.retry')}</Button></> : week.data ? t('myDay.kpi.hoursFoot', { billable: formatNumber(week.data.summary.billableHours), fresh: formatNumber(week.data.summary.newHours) }) : pending}
        to={week.isError ? undefined : '/time'}
      />
    ),
    reminders: canContracts && (
      <KpiTile
        key="reminders"
        tone="saffron"
        icon={<CalendarClock20Regular />}
        label={t('myDay.kpi.reminders')}
        value={reminders.isError ? '—' : reminders.total !== null ? formatNumber(reminders.total) : pending}
        foot={reminders.isError ? <>{t('portal.unavailable')} <Button size="small" disabled={reminders.isFetching}
          onClick={() => void reminders.refetch()}>{t('common.retry')}</Button></> : t('myDay.kpi.remindersFoot')}
        to={reminders.isError ? undefined : '/contracts'}
      />
    ),
    overdue: canBilling && (
      <KpiTile
        key="overdue"
        icon={<Receipt20Regular />}
        label={t('myDay.kpi.overdue')}
        value={overdue.isError ? '—' : overdue.data ? formatNumber(overdue.data.count) : pending}
        foot={overdue.isError ? <>{t('portal.unavailable')} <Button size="small" disabled={overdue.isFetching}
          onClick={() => void overdue.refetch()}>{t('common.retry')}</Button></> : overdue.data && canMoney ? t('myDay.kpi.overdueFoot', { amount: formatMoney(overdue.data.overdue) }) : t('myDay.kpi.overdueOpen')}
        to={overdue.isError ? undefined : '/billing/invoices?overdue=true'}
      />
    ),
    registry: (
      <KpiTile
        key="registry"
        tone="neutral"
        icon={<Warning20Regular />}
        label={t('myDay.kpi.registry')}
        value={registryFailed ? '—' : warnings == null ? pending : formatNumber(warnings)}
        foot={registryFailed ? t('portal.unavailable') : organizations == null ? pending : t('myDay.kpi.registryFoot', { count: organizations })}
      />
    ),
  };
  const shown = tileOrder[profile].map((name) => tiles[name]).filter(Boolean).slice(0, 4);
  if (shown.length === 0) return null;
  return <KpiRow compact label={t('myDay.kpiLabel')}>{shown}</KpiRow>;
}
