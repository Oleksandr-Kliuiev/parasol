import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../../api/client';
import { useCurrentUser } from '../../auth/CurrentUserContext';
import { timeKeys } from './api';
import { read, remember } from '../../shared/forms/receiptStorage';

export function useTimeReceipt(creating: boolean) {
  const slot = 'crm.time.receipt.' + useCurrentUser().id;
  const client = useQueryClient();
  const [key, setKey] = useState(() => creating ? read(slot) : null);
  const [attempt, setAttempt] = useState(0);
  const check = useQuery({
    queryKey: ['time-receipt', slot, key, attempt],
    enabled: Boolean(key), retry: false, gcTime: 0, refetchOnWindowFocus: false,
    queryFn: async ({ signal }) => {
      const { data } = await api.get<{ accepted: boolean }>('/api/v1/time/entries/receipts/' + encodeURIComponent(key!), signal);
      if (typeof data?.accepted !== 'boolean') throw new Error('Invalid receipt');
      if (data.accepted) void client.invalidateQueries({ queryKey: timeKeys.all });
      return data.accepted;
    },
  });
  const clear = (id: string) => {
    if (read(slot) === id) remember(slot, null);
  };
  const begin = () => {
    const id = key ?? crypto.randomUUID();
    remember(slot, id);
    return id;
  };
  const failed = (id: string, error: unknown) => {
    // An earlier attempt may still commit. Even a later validation failure must not erase its key.
    if (!key && error instanceof ApiError && error.status >= 400 && error.status < 500 && error.status !== 408
        && !error.code?.startsWith('TIM_CREATE_REQUEST_')) {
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
