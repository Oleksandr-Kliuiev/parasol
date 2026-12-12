import { useEffect, useRef } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { Button, Link, SearchBox, Skeleton, SkeletonItem, Text, makeStyles, useRestoreFocusTarget } from '@fluentui/react-components';
import { ArrowClockwise20Regular, Headset16Regular, Headset24Regular } from '@fluentui/react-icons';
import { useTranslation } from 'react-i18next';
import { h } from '../../../app/hearth';
import { Permissions, useCan, useCurrentUser } from '../../../auth/CurrentUserContext';
import { EmptyState } from '../../../shared/components/EmptyState';
import { ErrorState } from '../../../shared/components/ErrorState';
import { ListFooter } from '../../../shared/components/ListFooter';
import { PageHeader } from '../../../shared/components/PageHeader';
import { Panel } from '../../../shared/components/Panel';
import { FilterChips, FilterField, Toolbar } from '../../../shared/components/Toolbar';
import { formatDateTime, formatRelative } from '../../../shared/utils/format';
import { restoreDraftFocus } from '../../../shared/forms/restoreDraftFocus';
import { useDebouncedValue } from '../../../shared/utils/useDebouncedValue';
import { useActionFacts } from '../../actions/api';
import { ActionStatusBadge } from '../../actions/ActionStatusBadge';
import { RecordRow, RowMeta } from '../../billing/RecordRow';
import { useFlushStyles } from '../../billing/flushStyles';
import { ForbiddenPage } from '../../errors/ForbiddenPage';
import { CustomerFilter } from '../CustomerFilter';
import { ServiceReadLine } from '../ServiceReadLine';
import type { Ticket } from '../types';
import { useServiceReads, useTicketQueue } from './api';
import { TicketStatus, TicketPriority } from './TicketLabels';
import { TicketPanel } from './TicketPanel';

const useStyles = makeStyles({
  totals: { display: 'block', marginBottom: '12px', color: h.muted, fontSize: '13px', lineHeight: '19px', fontVariantNumeric: 'tabular-nums' },
  // The title opens the ticket: a link-styled button with a 24 px hit box (WCAG 2.5.8) that wraps like text.
  open: { textAlign: 'left', minHeight: '24px', fontWeight: 600, overflowWrap: 'anywhere' },
  end: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: '6px' },
});

/** Tickets across customers (M39.2, Work → Tickets): Atera stays the system of record, the CRM is where they are worked. */
export function TicketsPage() {
  const user = useCurrentUser();
  const canService = useCan(Permissions.serviceRead);
  if (!canService) return <ForbiddenPage />;
  // A new person or new rights start with a new list: no rows or panel of the previous reader stay on screen.
  return <Tickets key={`${user.id}:${[...user.permissions].sort().join(',')}`} />;
}

function Tickets() {
  const { t } = useTranslation(); const styles = useStyles(); const flush = useFlushStyles();
  const [params, setParams] = useSearchParams(); const location = useLocation(); const navigate = useNavigate();
  const search = params.get('search') ?? '';
  const canReadCustomers = useCan(Permissions.customersRead);
  const customer = params.get('customer');
  const term = search.trim().replace(/^#(?=\d+$)/, '');
  const debounced = useDebouncedValue(term);
  const changingSearch = term !== debounced;
  const all = params.get('show') === 'all';
  const mine = params.get('mine') === '1';
  const queue = useTicketQueue({ openOnly: !all, mine, organizationId: customer, search: debounced });
  const reads = useServiceReads();
  const ticketReads = reads.data?.filter((read) => read.source === 'tickets' || read.source === 'conversations');

  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    setParams(next, { replace: true });
  };
  // One ticket in a side panel with its own address (?ticket=), so Back closes it and other pages can link to it; a notice adds the
  // action it is about (&action=), whose card opens over the ticket.
  const peekId = params.get('ticket');
  const actionId = params.get('action');
  const open = (ticket: Ticket) => {
    const next = new URLSearchParams(params); next.set('ticket', ticket.id); next.delete('action'); setParams(next, { state: { ticketPeek: true } });
  };
  const close = () => {
    if ((location.state as { ticketPeek?: boolean } | null)?.ticketPeek) { void navigate(-1); return; }
    const next = new URLSearchParams(params); next.delete('ticket'); next.delete('action'); setParams(next, { replace: true });
  };
  // Which rows wait for someone to check an action at Atera: one lookup per page of rows (tickets come from Atera, M39).
  const facts = useActionFacts('atera', 'ticket', queue.data?.pages.map((page) => page.items.map((ticket) => String(ticket.externalId))) ?? []);
  // While another search or filter is read, the previous rows stay where they are, so a click on one still lands. They are not its
  // answer: the count line says the list is loading, and no count, end of list or empty answer is claimed for them.
  const stale = changingSearch || queue.isPlaceholderData;
  // A refresh re-reads the rows on screen; reading another search is not one, so the read line stays put above the list.
  const refreshing = queue.isFetching && !queue.isFetchingNextPage && !stale;
  const filtered = mine || debounced !== '' || customer !== null;
  const continuationError = queue.isFetchNextPageError && queue.items.length > 0;
  // Browser Back from a customer remounts this list with the drawer already open.
  const lastTicket = useRef(peekId);
  const searchField = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (peekId) lastTicket.current = peekId;
    else if (lastTicket.current && !queue.isPending) {
      // The drawer releases its modal scope after navigation. A direct link can also
      // refer to a ticket outside this page, in which case return to the search field.
      restoreDraftFocus(document.getElementById('ticket-' + lastTicket.current) ?? searchField.current);
      lastTicket.current = null;
    }
  }, [peekId, queue.isPending]);

  return <>
    <PageHeader title={t('tickets.title')} subtitle={t(all ? 'tickets.subtitleAll' : 'tickets.subtitle')}
      meta={reads.isError ? <Text role="status">{t('portal.unknownFreshness')}</Text> : ticketReads && !reads.isFetching && !refreshing && <ServiceReadLine reads={ticketReads} />}
      actions={<Button icon={<ArrowClockwise20Regular />} aria-label={t('tickets.refresh')} disabled={refreshing} disabledFocusable={refreshing}
        onClick={() => { void queue.refetch(); void reads.refetch(); }}>{t('common.refresh')}</Button>} />
    <Toolbar label={t('tickets.filters')}>
      <FilterField kind="search" label={t('tickets.search')}>
        <SearchBox ref={searchField} value={search} onChange={(_, d) => setParam('search', d.value)} placeholder={t('tickets.search')} />
      </FilterField>
      {!canReadCustomers && customer && <Button onClick={() => setParam('customer', null)}>{t('tickets.fields.customer')} ×</Button>}
      {canReadCustomers && <FilterField label={t('tickets.customerFilter')}>
        <CustomerFilter value={customer} onChange={(id) => setParam('customer', id)} placeholder={t('tickets.anyCustomer')} />
      </FilterField>}
      <FilterChips<'open' | 'all'> label={t('tickets.stateLabel')} value={all ? 'all' : 'open'} onChange={(value) => setParam('show', value === 'all' ? 'all' : null)}
        options={[{ value: 'open', label: t('tickets.show.open') }, { value: 'all', label: t('portal.recent') }]} />
      <FilterChips<'everyone' | 'mine'> label={t('tickets.whoLabel')} value={mine ? 'mine' : 'everyone'} onChange={(value) => setParam('mine', value === 'mine' ? '1' : null)}
        options={[{ value: 'everyone', label: t('tickets.who.everyone') }, { value: 'mine', label: t('tickets.who.mine') }]} />
    </Toolbar>
    {queue.error && !continuationError ? <ErrorState error={queue.error} onRetry={() => void queue.refetch()} /> : queue.isPending || (stale && queue.items.length === 0)
      ? <Skeleton aria-label={t('common.loading')}><SkeletonItem size={48} /></Skeleton>
      : <>
        {queue.total !== null && queue.total > 0 && <Text className={styles.totals} role="status">
          {stale ? t('common.loading') : t(all ? 'tickets.totalsAll' : 'tickets.totals', { count: queue.total })}</Text>}
        <Panel title={t('tickets.listTitle')} icon={<Headset16Regular />} flush className={flush.panel}>
          {queue.items.length > 0
            ? <ul className={flush.list} aria-busy={stale || undefined}>{queue.items.map((ticket) => <TicketRow key={ticket.id} ticket={ticket} onOpen={() => open(ticket)}
              check={(facts.facts.get(String(ticket.externalId))?.uncertain ?? 0) > 0} />)}</ul>
            : <EmptyState icon={<Headset24Regular />} message={t(filtered ? 'tickets.emptyFiltered' : all ? 'tickets.emptyAll' : 'tickets.empty')}
              action={filtered && <Button onClick={() => { const next = new URLSearchParams(params); next.delete('mine'); next.delete('search'); next.delete('customer'); setParams(next, { replace: true }); }}>{t('tickets.clearFilters')}</Button>} />}
          {continuationError && <div role="alert">{t('portal.moreFailed')} <Button onClick={() => void queue.fetchNextPage()}>{t('common.retry')}</Button></div>}
          <ListFooter shown={queue.items.length} total={stale ? null : queue.total} hasMore={!continuationError && Boolean(queue.hasNextPage)} loading={queue.isFetchingNextPage}
            onMore={() => void queue.fetchNextPage()} />
        </Panel>
      </>}
    <TicketPanel ticketId={peekId} actionId={actionId} onActionClose={() => setParam('action', null)} onClose={close} />
  </>;
}

/**
 * One ticket: its number and title open the panel; the customer, the person and the technician under it; at the end whether an action
 * asked of Atera needs a check, the priority and the status.
 */
function TicketRow({ ticket, onOpen, check }: { ticket: Ticket; onOpen: () => void; check: boolean }) {
  const { t } = useTranslation(); const styles = useStyles(); const restore = useRestoreFocusTarget();
  const at = ticket.lastActivityAt ?? ticket.createdAt;
  return <RecordRow icon={<Headset16Regular />} tone={ticket.isOpen ? 'iris' : 'neutral'}
    title={<Link {...restore} id={'ticket-' + ticket.id} as="button" type="button" className={styles.open} onClick={onOpen}>{`#${ticket.externalId} ${ticket.title}`}</Link>}
    meta={<RowMeta>
      {[ticket.organizationName, ticket.contactName, ticket.technicianName ?? t('tickets.fields.noTechnician')].filter(Boolean).join(' · ')}
      {' · '}<time dateTime={at} title={formatDateTime(at)}>{t(ticket.lastActivityAt ? 'portal.activity' : 'portal.created', { when: formatRelative(at) })}</time>
    </RowMeta>}
    end={<span className={styles.end}>
      {check && <ActionStatusBadge status="Uncertain" />}
      <TicketPriority priority={ticket.priority} /><TicketStatus ticket={ticket} />
    </span>} />;
}
