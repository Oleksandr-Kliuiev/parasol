import { Button, MessageBar, MessageBarActions, MessageBarBody, SearchBox, Spinner, Text, makeStyles, tokens } from '@fluentui/react-components';
import { ArrowClockwise16Regular, CheckmarkCircle20Regular, Info20Regular, TaskListSquareLtr16Regular, TaskListSquareLtr24Regular } from '@fluentui/react-icons';
import { useEffect, useId, useRef } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { AppLink } from '../../shared/components/AppLink';
import { EmptyState } from '../../shared/components/EmptyState';
import { Panel } from '../../shared/components/Panel';
import { ListFooter } from '../../shared/components/ListFooter';
import { useNotify } from '../../shared/components/useNotify';
import { errorMessage } from '../../shared/utils/errors';
import { formatDateTime, formatReadAt, todayIso } from '../../shared/utils/format';
import { useDebouncedValue } from '../../shared/utils/useDebouncedValue';
import { useListState } from '../../shared/utils/useListReturn';
import { useActivityActions } from './api';
import { Permissions, useCurrentUser } from '../../auth/CurrentUserContext';
import { usePersonalTasks } from './usePersonalTasks';
import { usePersonalTaskLink } from './usePersonalTaskLink';
import { activityUrl } from './activityNavigation';
import { TaskSourceButton } from './TaskSourceButton';
import type { Activity } from './types';
import { useActivityStatusCommands } from './useActivityStatusCommands';
import { ActivityStatusFeedback } from './ActivityStatusFeedback';
import { TaskTicketButton } from './TaskTicketButton';
import { TaskPeek } from './TaskPeek';

const useStyles = makeStyles({
  search: { width: '100%', minWidth: 0, maxWidth: '100%', marginBottom: tokens.spacingVerticalS },
  list: { listStyle: 'none', margin: 0, padding: 0 },
  row: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: tokens.spacingHorizontalS,
    paddingBlock: tokens.spacingVerticalS,
    borderBottom: `1px solid ${tokens.colorNeutralStroke3}`,
    ':last-child': { borderBottom: 'none' },
  },
  section: { flexBasis: '100%', color: tokens.colorNeutralForeground2, fontWeight: 600 },
  text: { display: 'flex', flexDirection: 'column', minWidth: 0, flex: '1 1 240px' },
  // The task and its customer are two links on top of each other: the task gets a 24 px tall target (WCAG 2.5.8).
  subject: { display: 'inline-flex', alignItems: 'center', minHeight: '24px' },
  actions: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: tokens.spacingHorizontalS, maxWidth: '100%', marginInlineStart: 'auto' },
  muted: { color: tokens.colorNeutralForeground3, fontSize: tokens.fontSizeBase200 },
  readAt: { color: tokens.colorNeutralForeground3, fontSize: '12.5px' },
  changed: { marginBottom: tokens.spacingVerticalS },
  overdue: { color: tokens.colorPaletteRedForeground1, fontSize: tokens.fontSizeBase200 },
  context: { position: 'absolute', width: '1px', height: '1px', overflow: 'hidden', clipPath: 'inset(50%)', whiteSpace: 'nowrap' },
});

/** Open tasks and meetings assigned to the signed-in user (FR-ACT-01, "My day"). */
export function MyTasksPanel({ onSummary }: SummaryProps = {}) {
  const user = useCurrentUser();
  if (!user.permissions.includes(Permissions.activitiesRead)) return null;
  const permissionsKey = JSON.stringify([...user.permissions].sort());
  return <PersonalTasks onSummary={onSummary} key={`${user.id}:${permissionsKey}`} employeeId={user.id} permissionsKey={permissionsKey}
    canWrite={user.permissions.includes(Permissions.activitiesWrite)} />;
}

export interface TaskSummary { employeeId: string; permissionsKey: string; total: number | null; failed: boolean }
interface SummaryProps { onSummary?: (summary: TaskSummary) => void }
const osloDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Oslo' });
function group(item: Activity, today: string) {
  if (!item.dueAt) return 'portal.undated';
  if (item.isOverdue) return 'portal.overdue';
  return osloDay.format(new Date(item.dueAt)) === today ? 'portal.today' : 'portal.later';
}

function PersonalTasks({ employeeId, permissionsKey, canWrite, onSummary }: SummaryProps & {
  employeeId: string; permissionsKey: string; canWrite: boolean;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const notify = useNotify();
  const actions = useActivityActions();
  const status = useActivityStatusCommands(actions);
  // Keep My day's total and the unfiltered position independent of the search results.
  const [input, setInput] = useListState('personalTaskSearch', '');
  const search = input.trim();
  const debounced = useDebouncedValue(search);
  const invalid = search.length > 160 || search.split(/\s+/).length > 5;
  const hint = useId();
  const waiting = Boolean(search) && !invalid && search !== debounced;
  const all = usePersonalTasks(employeeId, permissionsKey, '', !search);
  const matches = usePersonalTasks(employeeId, permissionsKey, search && !waiting && !invalid ? search : null);
  const tasks = search ? matches : all;
  const checking = waiting || tasks.checking;
  const data = tasks.items;
  const failed = Boolean(all.error); const total = all.total;
  useEffect(() => { onSummary?.({ employeeId, permissionsKey, total, failed }); }, [employeeId, permissionsKey, onSummary, total, failed]);
  const today = todayIso();
  const active = useRef(false);
  const refreshButton = useRef<HTMLButtonElement>(null);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const refreshTasks = () => {
    if (checking || invalid) return;
    status.clearConflicts();
    tasks.refresh();
    if (search) all.refresh();
  };
  const refreshAfterTicket = () => {
    refreshTasks();
    queueMicrotask(() => { if (active.current) refreshButton.current?.focus(); });
  };

  // The side panel of one task has its own address (?task=), so Back closes it and a link can open it.
  const [params, setParams] = useSearchParams(); const location = useLocation(); const navigate = useNavigate();
  const peek = usePersonalTaskLink(params, employeeId, permissionsKey, { items: data, checking, revision: tasks.revision });
  const peeked = peek.activity;
  const opener = useRef<HTMLElement | null>(null);
  const searchField = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (peek.open || !opener.current) return;
    const trigger = opener.current;
    opener.current = null;
    if (document.activeElement === document.body)
      (trigger.isConnected ? trigger : searchField.current)?.focus({ preventScroll: true });
  }, [peek.open]);
  const openPeek = (id: string, trigger: HTMLElement) => {
    opener.current = trigger;
    const next = new URLSearchParams(params); next.set('task', id);
    setParams(next, { state: { taskPeek: true }, preventScrollReset: true });
  };
  const closePeek = () => {
    if ((location.state as { taskPeek?: boolean } | null)?.taskPeek) { void navigate(-1); return; }
    const next = new URLSearchParams(params); next.delete('task'); setParams(next, { replace: true });
  };

  const currentPeek = useRef<string | null>(null);
  useEffect(() => { currentPeek.current = params.get('task'); }, [params]);
  const complete = async (activity: Activity) => {
    const outcome = await status.run('complete', activity);
    if (!active.current) return;
    if (outcome.kind === 'success') {
      notify(t('activities.completedNamed', { subject: activity.subject }));
      if (currentPeek.current?.toLowerCase() === activity.id) closePeek();
    }
    else if (outcome.kind === 'error') notify(t('errors.generic'), 'error', errorMessage(outcome.error, t));
  };

  // The same actions in the row and in the side panel: the alert it was made from, the ticket and its hours, done.
  // In the side panel there is room for the word next to the done mark.
  const actionsOf = (activity: Activity, labelled = false) => <>
    {labelled && status.isStale(activity) && <ActivityStatusFeedback activity={activity} />}
    <TaskSourceButton activity={activity} />
    <TaskTicketButton activity={activity} onCloseAfterChange={refreshAfterTicket} />
    {canWrite && <Button
      size="small"
      appearance="subtle"
      icon={<CheckmarkCircle20Regular />}
      // The visible words start the accessible name (WCAG 2.5.3); the task's name follows for a list of buttons.
      aria-label={labelled ? `${t('myDay.taskPeek.markDone')}: ${activity.subject}` : t('activities.completeNamed', { subject: activity.subject })}
      disabled={status.pending.has(activity.id) || status.isStale(activity)}
      disabledFocusable={status.pending.has(activity.id) || status.isStale(activity)}
      onClick={() => void complete(activity)}
    >{labelled ? t('myDay.taskPeek.markDone') : undefined}</Button>}
  </>;

  return (
    <Panel title={t('myDay.myTasks')} icon={<TaskListSquareLtr16Regular />} actions={<>
      {tasks.readAt !== null && <Text className={styles.readAt}>{t('myDay.tasksReadAt', { time: formatReadAt(new Date(tasks.readAt).toISOString()) })}</Text>}
      <Button ref={refreshButton} size="small" icon={<ArrowClockwise16Regular />}
        aria-label={t('myDay.refreshMyTasks')} disabled={checking || invalid} disabledFocusable={checking || invalid}
        onClick={refreshTasks}>{t('common.refresh')}</Button>
    </>}>
      <SearchBox ref={searchField} className={styles.search} value={input} onChange={(_, value) => setInput(value.value)}
        placeholder={t('myDay.taskSearch')} aria-label={t('myDay.taskSearch')} dismiss={{ 'aria-label': t('myDay.clearTaskSearch') }}
        aria-invalid={invalid} aria-describedby={invalid ? hint : undefined}
        onKeyDown={event => { if (event.key === 'Escape' && input) { event.stopPropagation(); setInput(''); } }} />
      {invalid && <Text id={hint} role="status">{t('myDay.taskSearchLimit')}</Text>}
      {checking && <Spinner size="small" label={t('common.loading')} />}
      {/* A later count differs from the list shown: say so and leave the refresh to the person (M17 keeps the rows). */}
      {tasks.changed && <MessageBar intent="info" className={styles.changed}><MessageBarBody>
        <Text role="status">{t('myDay.tasksChanged')}</Text>
      </MessageBarBody><MessageBarActions>
        <Button size="small" onClick={refreshTasks}>{t('myDay.tasksChangedRefresh')}</Button>
      </MessageBarActions></MessageBar>}
      {Boolean(tasks.error) && <MessageBar intent="error"><MessageBarBody><Text role="status">{t('myDay.myTasksReadFailed')}</Text></MessageBarBody></MessageBar>}
      {!checking && !invalid && !tasks.error && data.length === 0 && <div role="status"><EmptyState compact icon={<TaskListSquareLtr24Regular />}
        message={t(search ? 'myDay.noTaskMatches' : 'myDay.myTasksEmpty')} /></div>}
      <ul key={tasks.revision} className={styles.list}>
        {data.map((activity, index) => (
          <li key={activity.id} className={styles.row}>
            {(index === 0 || group(data[index - 1]!, today) !== group(activity, today)) &&
              <span className={styles.section}>{t(group(activity, today))}</span>}
            <span className={styles.text}>
              <AppLink className={styles.subject} to={activityUrl(activity.organizationId, activity.id)}>
                <Text weight="semibold">{activity.subject}</Text>
                <span className={styles.context}>{` · ${t('activities.openForCustomer', { customer: activity.organizationName ?? '' })}`}</span>
              </AppLink>
              <span className={activity.isOverdue ? styles.overdue : styles.muted}>
                <AppLink to={`/organizations/${activity.organizationId}`}>{activity.organizationName}</AppLink>
                {activity.dueAt ? ` · ${t(activity.isOverdue ? 'activities.overdueAt' : 'activities.dueAt', { at: formatDateTime(activity.dueAt) })}` : ''}
                {` · ${t('activities.loggedAt', { at: formatDateTime(activity.createdAt) })}`}
              </span>
              {status.isStale(activity) && <ActivityStatusFeedback activity={activity} />}
            </span>
            <span className={styles.actions}>
              {actionsOf(activity)}
              <Button size="small" appearance="subtle" icon={<Info20Regular />} aria-label={t('myDay.taskPeek.openNamed', { subject: activity.subject })}
                onClick={event => openPeek(activity.id, event.currentTarget)} />
            </span>
          </li>
        ))}
      </ul>
      <ListFooter shown={data.length} total={tasks.total} hasMore={tasks.hasMore} loading={tasks.loadingMore} onMore={() => void tasks.loadMore()} />
      <TaskPeek {...peek} onClose={closePeek} actions={peeked && actionsOf(peeked, true)} />
    </Panel>
  );
}
