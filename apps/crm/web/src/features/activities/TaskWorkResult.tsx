import { useEffect, useRef, useState } from 'react';
import { Button, DialogActions, DialogBody, DialogContent, DialogTitle, Spinner, Text } from '@fluentui/react-components';
import { useTranslation } from 'react-i18next';
import { errorMessage } from '../../shared/utils/errors';
import { formatNumber } from '../../shared/utils/format';
import { useTaskSource } from '../service/alerts/alertTasks';
import { useActivityActions } from './api';
import { useActivityStatusCommands } from './useActivityStatusCommands';
import { useSelectedActivity } from './useSelectedActivity';
import { ActivityStatusFeedback } from './ActivityStatusFeedback';
import type { TicketWorkRef } from './taskTicketTypes';

/** Saving a link changes the activity version. Offer completion only on a fresh, displayed activity. */
export function TaskWorkResult({ activityId, receipt, scope, linked, checking, onClose }: {
  activityId: string; receipt: { hours: number; ticket: TicketWorkRef }; scope: string;
  linked: boolean; checking: boolean; onClose: () => void;
}) {
  const { t } = useTranslation();
  const { ticket, hours } = receipt;
  const selected = useSelectedActivity({ organizationId: ticket.organizationId }, { kind: 'selected', activityId }, scope);
  const source = useTaskSource(activityId, true);
  const status = useActivityStatusCommands(useActivityActions());
  const [error, setError] = useState<unknown>(null);
  const [completed, setCompleted] = useState(false);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => { close.current?.focus(); }, [completed]);
  const task = selected.isSuccess && !selected.isFetching ? selected.data.activity : null;
  const stale = task && status.isStale(task);
  const finish = async () => {
    if (checking || !task || !linked || task.status !== 'Open' || stale || completed) return;
    setError(null);
    const result = await status.run('complete', task);
    if (result.kind === 'error') setError(result.error);
    if (result.kind === 'success') setCompleted(true);
  };
  return <DialogBody>
    <DialogTitle>{t('portal.timeSaved', { hours: formatNumber(hours), number: ticket.externalId })}</DialogTitle>
    <DialogContent>
      {completed ? <Text block role="status">{t('activities.completed')}</Text> : <>
        {checking || selected.isFetching ? <Spinner size="small" label={t('common.loading')} /> :
          !task || !linked ? <Text block role="alert">{t('taskTicket.conflict')}</Text> :
          <Text block weight="semibold">{[task.subject, task.assignee?.name, t(`activities.taskStatus.${task.status}`, { defaultValue: task.status })].filter(Boolean).join(' · ')}</Text>}
        {stale && task && <ActivityStatusFeedback activity={task} />}
        {error != null && <Text block role="alert">{errorMessage(error, t)}</Text>}
      </>}
      <Text block>{t('alerts.title')} · {source.data?.alert ? t(`alerts.states.${source.data.alert.state}`) : '—'}</Text>
      <Text block>{t('portal.alertSeparate')}</Text>
    </DialogContent>
    <DialogActions>
      <Button ref={close} onClick={onClose}>{t('common.close')}</Button>
      {!completed && !checking && task?.status === 'Open' && linked && <Button appearance="primary" disabled={status.pending.has(task.id) || Boolean(stale)}
        onClick={() => void finish()}>{t('portal.completeTask')}</Button>}
    </DialogActions>
  </DialogBody>;
}
