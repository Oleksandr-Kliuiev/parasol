import { useEffect, useState } from 'react';
import { Button, Text, makeStyles, tokens } from '@fluentui/react-components';
import { Timer20Regular, Pause20Regular, Play20Regular } from '@fluentui/react-icons';
import { useTranslation } from 'react-i18next';
import { formatDate, todayIso } from '../../shared/utils/format';
import { clockMs, minutesFor, pause, type Stopwatch, useWorkTimer } from './useWorkTimer';

const useStyles = makeStyles({
  row: { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '6px', marginBlock: '6px', minWidth: 0 },
  clock: { fontVariantNumeric: 'tabular-nums', fontWeight: 600, paddingInline: '6px', color: tokens.colorNeutralForeground1 },
  muted: { color: tokens.colorNeutralForeground2 },
});
function elapsed(ms: number) {
  const seconds = Math.floor(ms / 1000);
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(x => String(x).padStart(2, '0')).join(':');
}

export function WorkTimer({ onDuration, disabled }: { onDuration?: (value: Stopwatch) => void; disabled?: boolean }) {
  const { t } = useTranslation();
  const styles = useStyles();
  const { timer, put } = useWorkTimer();
  const [now, setNow] = useState(() => Date.now());
  const [discard, setDiscard] = useState(false);
  useEffect(() => {
    if (!timer || timer.started === null) return;
    const tick = () => setNow(Date.now());
    tick();
    const id = window.setInterval(tick, 1000);
    document.addEventListener('visibilitychange', tick);
    return () => { window.clearInterval(id); document.removeEventListener('visibilitychange', tick); };
  }, [timer]);
  const running = timer && timer.started !== null;
  const minutes = timer ? minutesFor(timer) : 0;
  return <div className={styles.row} role="group" aria-label={t('clock.label')}>
    {!timer ? <Button size="small" icon={<Timer20Regular />} disabled={disabled} onClick={() => {
      setDiscard(false); put({ id: crypto.randomUUID(), day: todayIso(), elapsed: 0, started: Date.now() });
    }}>{t('clock.start')}</Button> : <>
      <span role="timer" className={styles.clock}>{elapsed(clockMs(timer, now))}</span>
      {timer.day !== todayIso() && <Text size={200}>{formatDate(timer.day)}</Text>}
      {timer.receipt ? <Text role="status" size={200}>{t('clock.check')}</Text> : discard ? <>
        <Text size={200}>{t('clock.discard')}</Text>
        <Button size="small" disabled={disabled} onClick={() => { put(null); setDiscard(false); }}>{t('clock.reset')}</Button>
        <Button size="small" onClick={() => setDiscard(false)}>{t('common.cancel')}</Button>
      </> : <>
        <Button size="small" disabled={disabled} icon={running ? <Pause20Regular /> : <Play20Regular />}
          onClick={() => put(running ? pause(timer, Date.now()) : { ...timer, started: Date.now() })}>
          {t(running ? 'clock.pause' : 'clock.resume')}
        </Button>
        {!running && <Button size="small" disabled={disabled} appearance="subtle" onClick={() => setDiscard(true)}>{t('clock.reset')}</Button>}
        {!running && onDuration && minutes > 0 && minutes <= 1440 &&
          <Button size="small" disabled={disabled} onClick={() => onDuration(timer)}>{t('clock.use', { minutes })}</Button>}
        {!running && <Text className={styles.muted} size={200}>
          {t(minutes > 1440 ? 'clock.long' : minutes < 1 ? 'clock.short' : onDuration ? 'clock.review' : 'clock.available')}
        </Text>}
      </>}
    </>}
  </div>;
}
