import { useQuery } from '@tanstack/react-query';
import { api } from '../../api/client';
import { parseConnectionStatus } from './connectionStatusContract';

export function useConnectionStatus(employeeId: string, permissionsKey: string, enabled = true) {
  return useQuery({
    queryKey: ['integrations', 'connections', employeeId, permissionsKey],
    queryFn: async ({ signal }) => parseConnectionStatus((await api.get<unknown>('/api/v1/integrations/connections', signal)).data),
    enabled, retry: false, staleTime: 0, gcTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false,
  });
}
