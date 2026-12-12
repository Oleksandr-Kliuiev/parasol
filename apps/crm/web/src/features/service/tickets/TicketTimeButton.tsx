import { useRef, useState } from 'react';
import { Button, Text, useRestoreFocusTarget } from '@fluentui/react-components';
import { useTranslation } from 'react-i18next';
import { useCurrentUser, Permissions } from '../../../auth/CurrentUserContext';
import { useSavedServiceList } from '../useSavedServiceList';
import { TimeEntryDialogHost } from '../../time/TimeEntryDialog';
import type { TicketWorkRef } from '../../activities/taskTicketTypes';
import type { TicketDetail } from '../types';

export function TicketTimeButton({ ticket }: { ticket: TicketDetail }) {
  const user = useCurrentUser(); const { t } = useTranslation();
  const restore = useRestoreFocusTarget();
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  if (!user.permissions.includes(Permissions.timeOwn) && !user.permissions.includes(Permissions.timeManage)) return null;
  return <>
    <Button {...restore} ref={trigger} onClick={() => setOpen(true)}>{t('time.register')}</Button>
    {open && <VerifiedTime ticket={ticket} close={() => {
      setOpen(false);
      requestAnimationFrame(() => trigger.current?.focus());
    }} />}
  </>;
}

// Require the same customer ownership check as the task picker. The write checks it again under the lease.
function VerifiedTime({ ticket, close }: { ticket: TicketDetail; close: () => void }) {
  const { t } = useTranslation(); const user = useCurrentUser();
  const read = useSavedServiceList<TicketWorkRef>(['ticket-time', ticket.id], '/api/v1/service/work-tickets',
    { organizationId: ticket.organizationId, search: String(ticket.externalId) },
    { owner: JSON.stringify([user.id, user.permissions]), revision: 0 }, 1);
  const exact = read.items.find(item => item.id === ticket.id && item.externalId === ticket.externalId && item.organizationId === ticket.organizationId);
  if (read.checking) return <Text role="status">{t('common.loading')}</Text>;
  if (!exact) return <div role="alert">{t('portal.unverifiedTicket')} <Button onClick={read.refresh}>{t('common.retry')}</Button></div>;
  return <TimeEntryDialogHost open onClose={close} taskContext={{ activityId: null,
    organization: { id: ticket.organizationId, name: ticket.organizationName ?? ticket.organizationId }, ticket: exact }} />;
}
