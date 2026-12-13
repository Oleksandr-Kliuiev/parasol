import { useCallback, useMemo } from 'react';
import { queryOptions, useInfiniteQuery, useQueries, useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { api, query } from '../../api/client';
import {
  isWaiting, type ActionKind, type ActionPage, type ActionPreview, type ActionRequest, type ActionTargetFacts, type VendorAction,
} from './types';

const BASE = '/api/v1/actions';

export const actionKeys = {
  all: ['actions'] as const,
  one: (id: string) => ['actions', 'one', id] as const,
  // The page size is part of the key: the filter counts read one row, and that page must never stand in for the list's.
  log: (filters: ActionLogFilters, limit?: number) => ['actions', 'log', filters, limit ?? null] as const,
  kinds: (system: string) => ['actions', 'kinds', system] as const,
  facts: (system: string, targetType: string, ids: readonly string[]) => ['actions', 'facts', system, targetType, ids] as const,
};

/** The targets one lookup carries: a page of a list (the server's limit). */
export const factsLimit = 50;

export interface ActionLogFilters {
  system?: string;
  targetType?: string;
  targetId?: string;
  organizationId?: string;
  state?: 'attention' | 'waiting';
}

/** The preview, made by the server from saved data only: no vendor is asked. */
export async function previewAction(request: ActionRequest): Promise<ActionPreview> {
  return (await api.post<ActionPreview>(`${BASE}/preview`, request)).data;
}

/**
 * The command: the preview's token, and a key of this click so a repeat after a lost answer returns the same action instead of a
 * second one. A destructive action goes to the endpoint that demands a fresh sign-in.
 */
export async function requestAction(
  preview: ActionPreview, request: ActionRequest, commandKey: string, confirmation: { reason?: string; typedName?: string },
): Promise<VendorAction> {
  const url = preview.level === 'Destructive' ? `${BASE}/destructive` : BASE;
  return (await api.post<VendorAction>(url, {
    ...request, previewToken: preview.previewToken, commandKey, reason: confirmation.reason || null, typedName: confirmation.typedName || null,
  })).data;
}

export async function cancelAction(action: VendorAction): Promise<VendorAction> {
  return (await api.post<VendorAction>(`${BASE}/${action.id}/cancel`, undefined, action.etag)).data;
}

export async function settleAction(action: VendorAction, outcome: 'Succeeded' | 'Failed', reason: string): Promise<VendorAction> {
  return (await api.post<VendorAction>(`${BASE}/${action.id}/settle`, { outcome, reason }, action.etag)).data;
}

/**
 * Whether the person may ask for this kind now, so a form offers it only where a preview would let it through. Read only once the form
 * is about to offer it; false while unknown or unreadable.
 */
export function useActionAvailable(system: string, kind: string, enabled = true): boolean {
  return useActionAvailability(system, kind, enabled).available;
}

/** Lists that offer a retry need to distinguish an unreadable switch from one that is off. */
export function useActionAvailability(system: string, kind: string, enabled = true) {
  const result = useActionKinds(system, enabled);
  return {
    available: enabled && result.isSuccess && Array.isArray(result.data) && result.data.some((item) => item.kind === kind),
    failed: enabled && (result.isError || result.isPaused),
    retry: result.refetch,
  };
}

/** Whether the person may ask for this kind for many targets with one confirmation now (M45); false while unknown or unreadable. */
export function useBatchAvailable(system: string, kind: string, enabled = true): boolean {
  const { data } = useActionKinds(system, enabled);
  return enabled && Array.isArray(data) && data.some((item) => item.kind === kind && item.batch === true);
}

/**
 * Whether the person may ask for this kind now, or undefined while that is still being read: words that say whether a way is switched
 * on wait for the answer instead of changing under the reader (M47). An answer that cannot be read is a no.
 */
export function useActionOffer(system: string, kind: string, enabled = true): boolean | undefined {
  const { data, isError } = useActionKindsQuery(system, enabled);
  if (!enabled || isError) return false;
  return Array.isArray(data) ? data.some((item) => item.kind === kind) : undefined;
}

/** The kinds the person may ask for now, one read a minute shared by every form that offers one. */
function useActionKinds(system: string, enabled: boolean) {
  return useActionKindsQuery(system, enabled).data;
}

function useActionKindsQuery(system: string, enabled: boolean) {
  return useQuery({
    queryKey: actionKeys.kinds(system),
    enabled,
    queryFn: async ({ signal }) => (await api.get<ActionKind[]>(`${BASE}/kinds${query({ system })}`, signal)).data,
    staleTime: 60_000,
    retry: false,
  });
}

/** One action, read again every two seconds while the worker still has it (UX: a page that waits for the worker polls). */
export function useAction(id: string | null, initial?: VendorAction) {
  return useQuery({
    queryKey: actionKeys.one(id ?? ''),
    enabled: id !== null,
    initialData: initial,
    queryFn: async ({ signal }) => (await api.get<VendorAction>(`${BASE}/${id}`, signal)).data,
    refetchInterval: ({ state }) => (state.data && isWaiting(state.data.status) ? 2_000 : false),
    staleTime: 0,
  });
}

/** The log, newest first, a page at a time; it polls while an action on the loaded pages still waits for the worker. */
export function useActionLog(filters: ActionLogFilters, options: { enabled?: boolean; limit?: number } = {}) {
  const result = useInfiniteQuery<ActionPage, Error, InfiniteData<ActionPage, string | null>, ReturnType<typeof actionKeys.log>, string | null>({
    queryKey: actionKeys.log(filters, options.limit),
    enabled: options.enabled ?? true,
    initialPageParam: null,
    queryFn: async ({ pageParam, signal }) =>
      (await api.get<ActionPage>(`${BASE}${query({ ...filters, limit: options.limit, cursor: pageParam })}`, signal)).data,
    getNextPageParam: (last) => last.nextCursor,
    refetchInterval: ({ state }) => (state.data?.pages.some((page) => page.items.some((item) => isWaiting(item.status))) ? 5_000 : false),
  });
  const items = useMemo(() => result.data?.pages.flatMap((page) => page.items) ?? [], [result.data]);
  const last = result.data?.pages.at(-1);
  return { ...result, items, total: last?.totalCount ?? null, uncertain: last?.uncertain ?? 0, waiting: last?.waiting ?? 0 };
}

/**
 * The action facts beside a list's rows (M39): one lookup per page of targets (never one per row), merged into one map by target id.
 * A page whose lookup failed leaves its rows without facts; nothing is claimed about them.
 */
export function useActionFacts(system: string, targetType: string, pages: readonly (readonly string[])[], enabled = true) {
  const batches = pages.flatMap((ids) => chunks(ids, factsLimit));
  return useQueries({
    queries: batches.map((ids) => queryOptions({
      queryKey: actionKeys.facts(system, targetType, ids),
      enabled,
      retry: false,
      staleTime: 30_000,
      queryFn: async () => {
        const { data } = await api.post<{ items: ActionTargetFacts[] }>(`${BASE}/lookup`, { system, targetType, targetIds: ids });
        if (!Array.isArray(data?.items) || new Set(data.items.map(item => item?.targetId)).size !== data.items.length
          || !data.items.every(item => item && ids.includes(item.targetId)
          && (item.checkId == null || (typeof item.checkId === 'string' && /^[\w-]+$/.test(item.checkId)))
          && [item.done, item.waiting, item.uncertain].every(count => Number.isSafeInteger(count) && count >= 0))) {
          throw new Error('Invalid action lookup');
        }
        return data;
      },
      // A person may close the confirmation while the worker still has the hours.
      refetchInterval: ({ state }) => targetType === 'time-entry' && state.status === 'success'
        && state.data?.items.some(item => item.waiting > 0) ? 5_000 : false,
    })),
    combine: (results) => {
      const facts = new Map<string, ActionTargetFacts>();
      const known = new Set<string>();
      const failures = results.filter(r => r.isError || r.isPaused || r.data?.items.some(item => item.uncertain > 0 && !item.checkId));
      results.forEach((result, index) => {
        if (!result.isSuccess || result.isPaused) return;
        for (const item of result.data.items) facts.set(item.targetId, item);
        // The API omits targets with no history. Only a completed read can establish that absence.
        if (!result.isFetching) for (const id of batches[index]!) known.add(id);
      });
      return {
        facts, known, loading: results.some(r => r.isLoading), failed: failures.length > 0,
        retry: () => { for (const result of failures) void result.refetch(); },
      };
    },
  });
}

const chunks = (ids: readonly string[], size: number) =>
  Array.from({ length: Math.ceil(ids.length / size) }, (_, index) => ids.slice(index * size, (index + 1) * size));

/** After an action changed: every log, the facts beside list rows, the batches followed (M45) and the action itself are read again. */
export function useRefreshActions() {
  const client = useQueryClient();
  return useCallback((action?: VendorAction) => {
    if (action) client.setQueryData(actionKeys.one(action.id), action);
    void client.invalidateQueries({ queryKey: ['actions', 'log'] });
    void client.invalidateQueries({ queryKey: ['actions', 'facts'] });
    void client.invalidateQueries({ queryKey: ['actions', 'batch'] });
    void client.invalidateQueries({ queryKey: ['integrations', 'connections'] });
  }, [client]);
}
