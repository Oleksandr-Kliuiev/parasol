import { useState } from 'react';
import {
  Button, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle, Field, Input, makeStyles, useRestoreFocusTarget,
} from '@fluentui/react-components';
import { CalendarLtr20Regular } from '@fluentui/react-icons';
import { useTranslation } from 'react-i18next';
import { h } from '../../app/hearth';
import { localeOf } from '../../i18n';
import { Dialog } from '../../shared/components/Dialog';

const useStyles = makeStyles({
  trigger: { minWidth: 0, padding: '4px 8px', '@media (max-width: 480px)': { flex: '1 1 0', padding: '4px' } },
  range: { display: 'grid', justifyItems: 'center', minWidth: 0 },
  week: { display: 'inline-flex', alignItems: 'center', gap: '6px', fontFamily: h.display, fontSize: '16px', lineHeight: '20px',
    fontWeight: 600, fontVariantNumeric: 'tabular-nums' },
  days: { color: h.muted, fontSize: '12.5px', fontWeight: 400, lineHeight: '18px', fontVariantNumeric: 'tabular-nums' },
});

// Each ISO week belongs to its Thursday's year. The week containing 4 January is week 1.
function isoWeek(monday: string) {
  const thursday = new Date(monday + 'T12:00:00Z');
  thursday.setUTCDate(thursday.getUTCDate() + 3);
  const first = new Date(thursday);
  first.setUTCMonth(0, 4);
  first.setUTCDate(first.getUTCDate() + 3 - ((first.getUTCDay() + 6) % 7));
  return 1 + Math.round((thursday.getTime() - first.getTime()) / (7 * 86_400_000));
}

export function TimesheetWeekPicker({ monday, sunday, onPick }: {
  monday: string; sunday: string; onPick: (day: string) => void;
}) {
  const styles = useStyles();
  const { t, i18n } = useTranslation();
  const restore = useRestoreFocusTarget();
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(monday);
  const days = new Intl.DateTimeFormat(localeOf(i18n.language), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
    .formatRange(new Date(monday + 'T12:00:00Z'), new Date(sunday + 'T12:00:00Z'));
  const week = t('time.weekNumber', { week: isoWeek(monday) });
  return <>
    <Button {...restore} className={styles.trigger} appearance="subtle" aria-haspopup="dialog"
      aria-label={`${week}, ${days}. ${t('time.pickDate')}`} title={t('time.pickDate')}
      onClick={() => { setDate(monday); setOpen(true); }}>
      <span className={styles.range}>
        <span className={styles.week}><CalendarLtr20Regular aria-hidden />{week}</span>
        <span className={styles.days}>{days}</span>
      </span>
    </Button>
    <Dialog open={open} onOpenChange={(_, data) => setOpen(data.open)}>
      <DialogSurface>
        <form onSubmit={event => {
          event.preventDefault();
          if (date) { setOpen(false); onPick(date); }
        }}>
          <DialogBody>
            <DialogTitle>{t('time.pickDate')}</DialogTitle>
            <DialogContent>
              <Field label={t('time.fields.workDate')} required>
                <Input type="date" required min="0001-01-01" max="9999-12-26" value={date} onChange={(_, data) => setDate(data.value)} />
              </Field>
            </DialogContent>
            <DialogActions>
              <Button type="button" onClick={() => setOpen(false)}>{t('common.cancel')}</Button>
              <Button type="submit" appearance="primary" disabled={!date}>{t('common.open')}</Button>
            </DialogActions>
          </DialogBody>
        </form>
      </DialogSurface>
    </Dialog>
  </>;
}
