import { useCallback, useEffect, useState } from 'react';
import { Button, MessageBar, MessageBarActions, MessageBarBody, Text, makeStyles, useRestoreFocusTarget } from '@fluentui/react-components';
import { Add20Regular, CheckmarkCircle20Regular, ChevronLeft20Regular, ChevronRight20Regular, Clock20Regular, MoneyOff20Regular } from '@fluentui/react-icons';
import { useTranslation } from 'react-i18next';
import { cardSurface } from '../../app/hearth';
import { useListReturn, useListState } from '../../shared/utils/useListReturn';
import { ConfirmDialog } from '../../shared/components/ConfirmDialog';
import { StatGrid, StatTile } from '../../shared/components/KpiTile';
import { ErrorState } from '../../shared/components/ErrorState';
import { PageHeader } from '../../shared/components/PageHeader';
import { Toolbar } from '../../shared/components/Toolbar';
import { useKeptWhileClosing } from '../../shared/components/useKeptWhileClosing';
import { useNotify } from '../../shared/components/useNotify';
import { errorMessage } from '../../shared/utils/errors';
import { formatDate, formatNumber, todayIso } from '../../shared/utils/format';
import { addDays, startOfWeek } from '../../shared/utils/week';
import { useCurrentUser } from '../../auth/CurrentUserContext';
import { ActionLookupDialog } from '../actions/ActionDetailDialog';
import { ActionDialog } from '../actions/ActionDialog';
import { systemName } from '../integrations/labels';
import { useAllTimeEntries, useTimeActions } from './api';
import { PowerOfficeDialog } from './PowerOfficeTime';
import { TimeEntryDialogHost } from './TimeEntryDialog';
import { TimesheetWeekPicker } from './TimesheetWeekPicker';
import { TimesheetDay } from './TimesheetDay';
import { WorkTimer } from './WorkTimer';
import { WeekReview } from './WeekReview';
import { useTimeRecordings, type RecordingCheck } from './timeRecordings';
import type { TimeEntry } from './types';

const useStyles = makeStyles({
  // The week switcher of the reference calendar: arrows around the week, then "This week". The week is named by its
  // number (how Norwegian offices talk about it) with its days under it, so the bar stays one line on a phone.
  toolbar: { flexWrap: 'wrap' },
  earlier: { display: 'none', '@media (max-width: 600px)': { display: 'block', padding: '8px' } },
  folded: { '@media (max-width: 600px)': { display: 'none' } },
  // Three figures of the week in one row; on a phone the third takes the whole second row instead of half of it.
  stats: {
    gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
    '@media (max-width: 560px)': { gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', '& > :nth-child(3)': { gridColumn: '1 / -1' } },
  },
  week: { ...cardSurface, overflow: 'hidden', minWidth: 0 },
});

/** The week a technician books their own hours in (FR-TIM-02). */
export function TimesheetPage() {
  const styles = useStyles();
  const { t } = useTranslation();
  const notify = useNotify();
  const actions = useTimeActions();
  useListReturn();
  const today = todayIso();
  const [monday, setMonday] = useListState('week', startOfWeek(today));
  const [dialog, setDialog] = useState<{ entry?: TimeEntry; date?: string } | null>(null);
  const shown = useKeptWhileClosing(dialog);
  const [goEntry, setGoEntry] = useState<string | null>(null);
  const [removing, setRemoving] = useState<TimeEntry | null>(null);
  const shownRemoval = useKeptWhileClosing(removing);
  const restoreFocusTarget = useRestoreFocusTarget();
  const sunday = addDays(monday, 6);
  // A week is short: all of it is loaded, page after page, so no day misses an entry (DEV-12).
  const { data, error, isPending, refetch } = useAllTimeEntries({ from: monday, to: sunday, mine: true });
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const [expanded, setExpanded] = useListState('earlier', false);
  const [target, setTarget] = useState('');
  const locate = useCallback((day: string) => setMonday(startOfWeek(day)), [setMonday]);
  const previous = data && days.includes(today) ? days.filter(day => day < today && !data.items.some(e => e.workDate === day)) : [];
  const todayHours = data && days.includes(today)
    ? data.items.filter(e => e.workDate === today).reduce((total, e) => total + e.hours, 0) : undefined;
  const switchWeek = (day: string) => {
    setTarget('');
    setExpanded(false);
    locate(day);
  };
  const showDay = (day: string) => {
    locate(day);
    setExpanded(day < today && startOfWeek(day) === startOfWeek(today));
    setTarget('day-' + day);
  };
  useEffect(() => {
    if (!target) return;
    // Wait for the closing modal to release focus. A new user action, even while the week
    // is still loading, takes precedence over the requested jump.
    const cancel = () => setTarget('');
    document.addEventListener('keydown', cancel, true);
    document.addEventListener('pointerdown', cancel, true);
    const timer = data && window.setTimeout(() => {
      const element = document.getElementById(target) ??
        (target.startsWith('go-') ? document.getElementById('entry-' + target.slice(3)) : null);
      if (!element || document.querySelector('[aria-modal="true"]')) return;
      element.focus();
      element.scrollIntoView?.({ block: 'center' });
      setTarget('');
    }, 260);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('keydown', cancel, true);
      document.removeEventListener('pointerdown', cancel, true);
    };
  }, [target, data]);
  const waiting = data?.items.filter((e) => e.status === 'New').length;
  const hoursText = (hours: number | undefined) => (hours === undefined ? t('myDay.loadingValue') : t('myDay.kpi.hoursValue', { hours: formatNumber(hours) }));

  const user = useCurrentUser();
  const recordings = useTimeRecordings(data?.items ?? [], user.id);
  const [recording, setRecording] = useState<TimeEntry | null>(null);
  const shownRecording = useKeptWhileClosing(recording);
  const [checking, setChecking] = useState<RecordingCheck | null>(null);

  // Deleting an entry cannot be undone, so it asks first; the day's register button then takes the focus the row had.
  const remove = async () => {
    if (!removing) return;
    try {
      await actions.remove.mutateAsync(removing.id);
      setRemoving(null);
      notify(t('time.deleted'));
      document.getElementById(`register-${removing.workDate}`)?.focus();
    } catch {
      // The dialog stays and says why.
    }
  };

  return (
    <>
      <PageHeader
        title={t('time.myTimesheet')}
        subtitle={t('time.myTimesheetSubtitle')}
        actions={
          <Button {...restoreFocusTarget} appearance="primary" icon={<Add20Regular />} onClick={() => setDialog({ date: todayIso() })}>
            {t('time.register')}
          </Button>
        }
      />
      <WorkTimer />
      <Toolbar className={styles.toolbar}>
        <Button icon={<ChevronLeft20Regular />} aria-label={t('time.previousWeek')} disabled={monday === '0001-01-01'}
          onClick={() => switchWeek(addDays(monday, -7))} />
        <TimesheetWeekPicker monday={monday} sunday={sunday} onPick={showDay} />
        <Button icon={<ChevronRight20Regular />} aria-label={t('time.nextWeek')} disabled={sunday === '9999-12-26'}
          onClick={() => switchWeek(addDays(monday, 7))} />
        <Button onClick={() => switchWeek(today)}>{t('time.thisWeek')}</Button>
        <Button onClick={() => showDay(today)}>
          {t('portal.today')}{todayHours !== undefined && ' · ' + hoursText(todayHours)}
        </Button>
      </Toolbar>

      {error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : (
        <>
          <StatGrid className={styles.stats}>
            <StatTile icon={<Clock20Regular />} tone="ember" label={t('time.fields.hours')} value={hoursText(data?.summary.hours)}
              note={data && t('time.billableTotal', { hours: formatNumber(data.summary.billableHours) })} />
            <StatTile icon={<CheckmarkCircle20Regular />} tone="spruce" label={t('time.statuses.Approved')} value={hoursText(data?.summary.approvedHours)}
              note={waiting !== undefined ? t('time.pendingCount', { count: waiting }) : undefined} />
            <StatTile icon={<MoneyOff20Regular />} label={t('time.nonBillable')}
              value={hoursText(data ? data.summary.hours - data.summary.billableHours : undefined)} />
          </StatGrid>
          {data && <WeekReview key={user.id + monday} items={data.items} days={days} today={today}
            recordings={recordings} showDay={showDay} locate={id => setTarget('entry-' + id)} />}
          {[recordings.atera, recordings.go].map(provider => provider.failed && (
            <MessageBar key={provider.system} intent="warning" layout="multiline">
              <MessageBarBody>{t('time.recordingUnavailable', { system: systemName(t, provider.system) })}</MessageBarBody>
              <MessageBarActions><Button onClick={provider.retry}>{t('common.retry')}</Button></MessageBarActions>
            </MessageBar>
          ))}
          <div className={styles.week} aria-busy={isPending || recordings.atera.loading || recordings.go.loading}>
            {previous.length > 0 && <div className={styles.earlier}>
              <Button size="small" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
                {t('portal.emptyDays')} · {previous.length}
              </Button>
            </div>}
            {days.map((day) => (
              <div key={day} className={!expanded && previous.includes(day) ? styles.folded : undefined}>
              <TimesheetDay day={day} today={day === today} entries={(data?.items ?? []).filter((e) => e.workDate === day)}
                loading={isPending} recordings={recordings} onCheck={setChecking} onRecord={setRecording} onPowerOffice={setGoEntry}
                onRegister={(date) => setDialog({ date })} onEdit={(entry) => setDialog({ entry })} onRemove={setRemoving} />
              </div>
            ))}
          </div>
        </>
      )}

      <ConfirmDialog open={removing !== null} busy={actions.remove.isPending}
        title={t('time.deleteTitle', { hours: formatNumber(shownRemoval?.hours ?? 0), organization: shownRemoval?.organizationName ?? '', date: formatDate(shownRemoval?.workDate) })}
        confirm={t('time.deleteConfirm')} error={actions.remove.error ? errorMessage(actions.remove.error, t) : null}
        onConfirm={() => void remove()} onCancel={() => { setRemoving(null); actions.remove.reset(); }}>
        {t('time.deleteBody')}
      </ConfirmDialog>
      <PowerOfficeDialog onLocate={locate} selected={goEntry} clear={(id) => {
        setGoEntry(null);
        if (id) setTarget('go-' + id);
      }} />
      <TimeEntryDialogHost onSaved={(_, id, day) => { locate(day); setTarget('entry-' + id); }} open={dialog !== null} entry={shown?.entry}
        recordedInGo={shown?.entry && recordings.go.rows.get(shown.entry.id)?.recorded} defaultDate={shown?.date} onClose={() => setDialog(null)} />
      <ActionDialog
        request={recording ? { system: 'atera', kind: 'time.record', targetType: 'time-entry', targetId: recording.id, parameters: {} } : null}
        title={t('time.recordTitle', { number: `#${shownRecording?.externalTicketId ?? ''}` })} confirm={t('time.recordConfirm')}
        details={<Text block>{t('time.recordLater')}</Text>} onClose={() => setRecording(null)} />
      <ActionLookupDialog lookup={checking && { id: checking.id, system: checking.system, kind: 'time.record',
        targetType: 'time-entry', targetId: checking.entryId }} onClose={() => setChecking(null)} />
    </>
  );
}
