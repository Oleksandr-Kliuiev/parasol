import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, ApiError } from '../../../api/client';
import { useCurrentUser } from '../../../auth/CurrentUserContext';
import type { VendorAction } from '../../actions/types';
import type { TicketDetail } from '../types';

// Only an opaque command id is retained in this tab. No preview token or text goes to browser storage.
const memory = new Map<string, string>();
function read(slot: string) {
  try { return sessionStorage.getItem(slot) ?? memory.get(slot); }
  catch { return memory.get(slot); }
}
function write(slot: string, value?: string) {
  if (value) memory.set(slot, value); else memory.delete(slot);
  try {
    if (value) sessionStorage.setItem(slot, value);
    else sessionStorage.removeItem(slot);
  } catch { /* Storage can be unavailable. The tab still remembers the key while the app runs. */ }
}

export function useCommentReceipt(ticket: TicketDetail, mode: 'reply' | 'note') {
  const user = useCurrentUser();
  const slot = JSON.stringify(['ticket-command', user.id, ticket.system, ticket.id, mode]);
  const [pending, setPending] = useState(() => read(slot));
  const [retry, setRetry] = useState(false);
  const check = useQuery({
    queryKey: ['actions', 'receipt', slot, pending], enabled: false, retry: false, gcTime: 0,
    queryFn: async ({ signal }) => {
      const item = (await api.get<VendorAction>(`/api/v1/actions/by-command/${pending}`, signal)).data;
      if (item.requestedBy !== user.id || item.kind !== 'ticket.' + mode || item.system !== ticket.system ||
          item.targetType !== 'ticket' || item.targetId !== String(ticket.externalId)) throw new Error('Receipt mismatch');
      return item;
    },
  });
  const clear = (key: string) => {
    if (read(slot) === key) write(slot);
    setPending(current => current === key ? undefined : current);
    setRetry(false);
  };
  const receipt = () => {
    const key = pending ?? crypto.randomUUID();
    return {
      key,
      remember: () => { write(slot, key); setPending(key); setRetry(false); },
      clear: () => clear(key),
    };
  };
  const verify = async () => {
    const { error } = await check.refetch();
    setRetry(error instanceof ApiError && error.status === 404 && error.code === 'VND_NOT_FOUND');
  };
  return { pending, retry, verify, check, receipt, acknowledge: () => { if (pending) clear(pending); } };
}
