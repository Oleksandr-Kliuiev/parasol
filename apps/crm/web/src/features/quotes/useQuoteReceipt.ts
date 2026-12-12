import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, ApiError } from '../../api/client';
import { useCurrentUser } from '../../auth/CurrentUserContext';
import type { Quote } from './types';
import { read, remember } from '../../shared/forms/receiptStorage';

export function useQuoteReceipt(creating: boolean) {
  const slot = 'crm.quote.receipt.' + useCurrentUser().id;
  const [key, setKey] = useState(() => creating ? read(slot) : null);
  const [attempt, setAttempt] = useState(0);
  const check = useQuery({
    queryKey: ['quote-receipt', slot, key, attempt],
    enabled: Boolean(key), retry: false, gcTime: 0, refetchOnWindowFocus: false,
    queryFn: async ({ signal }) => {
      try {
        const { data } = await api.get<Quote>('/api/v1/sales/quotes/receipts/' + encodeURIComponent(key!), signal);
        if (!data?.id) throw new Error('Invalid receipt');
        return { id: data.id, number: data.number };
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return null;
        throw error;
      }
    },
  });
  const clear = (id: string) => {
    if (read(slot) === id) remember(slot, null);
  };
  const begin = () => {
    const id = key ?? read(slot) ?? crypto.randomUUID();
    remember(slot, id);
    return id;
  };
  const failed = (id: string, error: unknown) => {
    // An earlier attempt may still commit. Even a later validation failure must not erase its key.
    if (!key && error instanceof ApiError && error.status >= 400 && error.status < 500 && error.status !== 408
        && error.status !== 409) {
      clear(id);
      return false;
    }
    setKey(id);
    setAttempt(value => value + 1);
    return true;
  };
  return {
    key, check, begin, clear, failed,
    blocked: Boolean(key && (!check.isSuccess || check.data || check.isFetching)),
    separate() { if (key) clear(key); setKey(null); },
  };
}
