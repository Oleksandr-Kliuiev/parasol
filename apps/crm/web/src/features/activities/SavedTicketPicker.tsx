import { useEffect, useState } from 'react';
import { Button, Field, Input, Radio, RadioGroup, Spinner, Text, makeStyles, tokens } from '@fluentui/react-components';
import { useTranslation } from 'react-i18next';
import { useDebouncedValue } from '../../shared/utils/useDebouncedValue';
import { ErrorState } from '../../shared/components/ErrorState';
import { formatDateTime } from '../../shared/utils/format';
import { useSavedServiceList } from '../service/useSavedServiceList';
import type { TicketWorkRef } from './taskTicketTypes';

const useStyles = makeStyles({
  list: { maxHeight: '40vh', overflowY: 'auto', padding: tokens.spacingHorizontalXS },
  details: { display: 'grid', overflowWrap: 'anywhere', gap: tokens.spacingVerticalXXS },
  footer: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: tokens.spacingHorizontalM, paddingBlock: tokens.spacingVerticalS },
});

/** Search the whole verified customer scope. Never retain a selection from another query. */
export function SavedTicketPicker({ organizationId, scope, revision, selectedId, onSelect, onInvalidate, disabled }: {
  organizationId: string; scope: string; revision: number; selectedId: string | null;
  onSelect: (ticket: TicketWorkRef) => void; onInvalidate: () => void; disabled: boolean;
}) {
  const { t } = useTranslation(); const styles = useStyles(); const [filter, setFilter] = useState('');
  const term = filter.trim().replace(/^#(?=\d+$)/, '');
  const search = useDebouncedValue(term, 200);
  const tickets = useSavedServiceList<TicketWorkRef>(['task-work-tickets', search], '/api/v1/service/work-tickets',
    { organizationId, search: search || undefined }, { owner: scope, revision }, 50);
  const current = term === search;
  const valid = current && tickets.available && tickets.items.some(item => item.id === selectedId);
  useEffect(() => { if (selectedId && !valid) onInvalidate(); }, [valid, selectedId, onInvalidate]);
  return <section aria-label={t('taskTicket.choose')}>
    <Field label={t('taskTicket.filter')} hint={t('taskTicket.filterHint')}>
      <Input value={filter} onChange={(_, data) => { onInvalidate(); setFilter(data.value); }} disabled={disabled} />
    </Field>
    {(!current || tickets.checking) && <Spinner size="small" label={t('taskTicket.loading')} />}
    {current && tickets.error && <ErrorState error={tickets.error} onRetry={tickets.refresh} />}
    {current && tickets.available && <>
      {tickets.items.length === 0 ? <Text role="status">{t(search ? 'taskTicket.noMatch' : 'taskTicket.empty')}</Text> :
          <RadioGroup className={styles.list} aria-label={t('taskTicket.choose')} value={selectedId ?? ''} disabled={disabled}
            onChange={(_, data) => { const ticket = tickets.items.find(item => item.id === data.value); if (ticket) onSelect(ticket); }}>
            {tickets.items.map(ticket => <Radio key={ticket.id} value={ticket.id} aria-label={`#${ticket.externalId} · ${ticket.title}`} label={<span className={styles.details}>
              <Text weight="semibold">#{ticket.externalId} · {ticket.title}</Text>
              <Text size={200}>{t(`tickets.statuses.${ticket.status}`, { defaultValue: ticket.status })} · {t('taskTicket.imported', { at: formatDateTime(ticket.importedAt) })}</Text>
            </span>} />)}
          </RadioGroup>}
      <div className={styles.footer}>
        {tickets.total !== null && <Text aria-live="polite">{t('common.shownOf', { shown: tickets.items.length, total: tickets.total })}</Text>}
        {tickets.hasNextPage && <Button disabled={tickets.isFetchingNextPage || disabled} disabledFocusable={tickets.isFetchingNextPage || disabled}
          onClick={() => void tickets.fetchNextPage()}>{t('common.loadMore')}</Button>}
      </div>
    </>}
  </section>;
}
