import { useQuery } from '@tanstack/react-query';
import { api, ApiError } from '../../api/client';
import { activitySelection } from './activityNavigation';
import type { Activity } from './types';

/** An unloaded row is not evidence that an assignment is gone. Never page through the queue for a link. */
export function usePersonalTaskLink(params: URLSearchParams, employeeId: string, permissionsKey: string,
  tasks: { items: Activity[]; checking: boolean; revision: number }) {
  const selection = activitySelection(params, 'task');
  const id = selection.kind === 'selected' ? selection.activityId : null;
  const loaded = id ? tasks.items.find(item => item.id === id) : undefined;
  const lookup = !loaded && !tasks.checking ? id : null;
  const detail = useQuery({
    queryKey: ['activities', 'personal-link', employeeId, permissionsKey, lookup, tasks.revision],
    enabled: lookup !== null,
    queryFn: async ({ signal }) => {
      try {
        const { data } = await api.get<Activity>(`/api/v1/activities/personal/${lookup}`, signal);
        return data.id === lookup && data.status === 'Open' && data.assignee?.id === employeeId ? data : null;
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return null;
        throw error;
      }
    },
    retry: false, gcTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false,
  });
  const loading = tasks.checking || (lookup !== null && detail.isFetching);
  const failed = lookup !== null && detail.isError && !loading;
  return {
    open: selection.kind !== 'all',
    invalid: selection.kind === 'invalid',
    activity: loading || failed ? null : loaded ?? detail.data ?? null,
    loading, onRetry: failed ? () => void detail.refetch() : undefined,
  };
}
