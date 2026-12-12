import { useEffect, useState } from 'react';
import { Button } from '@fluentui/react-components';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useReviewStyles } from '../../shared/components/useReviewStyles';
import { useAlertTaskAccess } from '../service/alerts/alertTasks';
import { activityKeys } from '../activities/api';
import { assignCritical } from './assignCritical';

export function CriticalRule() {
  const { user, write } = useAlertTaskAccess();
  const s = useReviewStyles();
  const { t } = useTranslation();
  const client = useQueryClient();
  const [enabled, setEnabled] = useState(false);
  const [failed, setFailed] = useState(false);
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!write || !enabled) return;
    const controller = new AbortController();
    const { signal } = controller;
    const run = async () => {
      try {
        await assignCritical(user.id, signal, () => {
          if (!signal.aborted) setCount(v => v + 1);
          void client.invalidateQueries({ queryKey: activityKeys.all });
        });
        if (!signal.aborted) timeout = window.setTimeout(() => void run(), 300_000);
      } catch {
        if (!signal.aborted) {
          setFailed(true); setEnabled(false);
          void client.invalidateQueries({ queryKey: activityKeys.all });
        }
      }
    };
    let timeout = window.setTimeout(() => void run(), 0);
    return () => { controller.abort(); window.clearTimeout(timeout); };
  }, [write, enabled, user.id, client]);
  if (!write) return null;
  return <div className={s.row}>
    <span className={s.note}>{t('brief.rule')}</span>
    <Button size="small" aria-pressed={enabled} onClick={() => { setFailed(false); setEnabled(!enabled); }}>
      {t(enabled ? 'brief.stop' : 'brief.start')}
    </Button>
    {failed ? <span role="alert" className={s.warning}>{t('brief.failed')}</span> :
      (enabled || count > 0) && <span role="status">{t('brief.created', { n: count })}</span>}
  </div>;
}
