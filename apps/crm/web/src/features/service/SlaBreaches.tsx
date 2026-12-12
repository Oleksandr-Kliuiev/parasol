import { useState } from 'react';
import { Button, Link, Spinner, makeStyles } from '@fluentui/react-components';
import { useTranslation } from 'react-i18next';
import { ErrorState } from '../../shared/components/ErrorState';
import { useSlaReport } from './api';
import type { SlaOrganizationRow } from './types';

const useStyles = makeStyles({
  list: { display: 'grid', rowGap: '6px', padding: '0', margin: '8px 0', listStyleType: 'none', overflowWrap: 'anywhere' },
  controls: { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '6px' },
});

type Props = { row: SlaOrganizationRow; period: string; openTicket: (id: string) => void };

export function SlaBreaches({ row, period, openTicket }: Props) {
  const { t } = useTranslation(); const styles = useStyles();
  const [expanded, setExpanded] = useState(false);
  return <>
    <div className={styles.controls}>
      {row.breaches.slice(0, 3).map(ticket => <Link key={ticket.ticketId} as="button"
        onClick={() => openTicket(ticket.ticketId)}>#{ticket.externalId}</Link>)}
      <Button size="small" appearance="subtle" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        {t('portal.allBreaches', { count: row.breachCount })}
      </Button>
    </div>
    {expanded && <BreachPage row={row} period={period} openTicket={openTicket} />}
  </>;
}

function BreachPage({ row, period, openTicket }: Props) {
  const { t } = useTranslation(); const styles = useStyles();
  const [offset, setOffset] = useState(0);
  const page = useSlaReport(period, row.organizationId, offset);
  const current = page.data?.organizations.find(item => item.organizationId === row.organizationId);
  const items = current?.breaches ?? [];
  return <>
    {page.isPending ? <Spinner size="small" label={t('common.loading')} /> : page.error ?
      <ErrorState error={page.error} onRetry={() => void page.refetch()} /> :
      <ul className={styles.list}>{items.map(ticket => <li key={ticket.ticketId}>
        <Link as="button" onClick={() => openTicket(ticket.ticketId)}>#{ticket.externalId} · {ticket.title}</Link>
        {ticket.responseBreached && <div>{t('portal.slaDetail', { metric: t('sla.fields.response'), actual: ticket.responseMinutes, target: ticket.responseTarget })}</div>}
        {ticket.resolutionBreached && <div>{t('portal.slaDetail', { metric: t('sla.fields.resolution'), actual: ticket.resolutionMinutes, target: ticket.resolutionTarget })}</div>}
      </li>)}</ul>}
    <div className={styles.controls}>
      {offset > 0 && <Button size="small" onClick={() => setOffset(Math.max(0, offset - 10))}>{t('portal.prev')}</Button>}
      {items.length > 0 && offset + items.length < (current?.breachCount ?? 0) &&
        <Button size="small" onClick={() => setOffset(offset + items.length)}>{t('portal.next')}</Button>}
    </div>
  </>;
}
