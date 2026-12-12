import { Badge } from '@fluentui/react-components';
import { useTranslation } from 'react-i18next';
import type { Ticket } from '../types';

export function TicketStatus({ ticket }: { ticket: Pick<Ticket, 'isOpen' | 'status'> }) {
  const { t } = useTranslation();
  return <Badge appearance="tint" color={ticket.isOpen ? 'informative' : 'subtle'}>
    {t(`tickets.statuses.${ticket.status}`, { defaultValue: ticket.status })}
  </Badge>;
}

export function TicketPriority({ priority }: { priority: Ticket['priority'] }) {
  const { t } = useTranslation();
  if (!priority) return null;
  return <Badge appearance="outline" color={priority === 'Critical' || priority === 'High' ? 'danger' : 'informative'}>
    {t(`tickets.priorities.${priority}`, { defaultValue: priority })}
  </Badge>;
}
