import { useState } from 'react';
import { Button, Text } from '@fluentui/react-components';
import { useTranslation } from 'react-i18next';
import { AppLink } from '../../shared/components/AppLink';
import type { TicketComment, TicketDetail } from '../service/types';
import { DraftAssistant } from './DraftAssistant';

function publicConversation(ticket: string, comments: TicketComment[]) {
  const lines = comments.filter(c => !c.isInternal && (c.author === 'EndUser' || c.author === 'Technician'))
    .map(c => (c.author === 'EndUser' ? 'Customer' : 'Support') + ' — ' + c.text);
  return [ticket, ...lines].join('\n').replace(/[\w.+-]+@[\w.-]+\.[a-z]+/gi, '[…]');
}

export function TicketHelp({ ticket, comments, canWrite, onReply }: {
  ticket: TicketDetail; comments: TicketComment[]; canWrite: boolean; onReply?: (draft: string) => void;
}) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const last = [...comments].reverse().find(c => c.author === 'EndUser' && !c.isInternal);
  // Search only the local CRM ticket index. Never pass conversation contents in a link.
  const keywords = ticket.title.match(/[\p{L}\d-]{4,}/gu)?.filter(w => !/^\d+$/.test(w)) ?? [];
  const keyword = [...keywords].sort((a, b) => b.length - a.length)[0];
  return <>
    {last && <div><Button size="small" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>{t('assist.latest')}</Button>
      {expanded && <Text block style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{last.text}</Text>}</div>}
    {keyword && <AppLink to={'/tickets?' + new URLSearchParams({ show: 'all', search: keyword, customer: ticket.organizationId })}>
      {t('assist.similar', { keyword })}
    </AppLink>}
    <DraftAssistant text={publicConversation(ticket.title, comments)} modes={canWrite ? ['summary', 'reply', 'work'] : ['summary', 'work']} onReply={onReply} />
  </>;
}
