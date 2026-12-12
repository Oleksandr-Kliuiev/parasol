import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigationType } from 'react-router';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useCurrentUser } from '../../auth/CurrentUserContext';

interface Visit {
  values: Map<string, unknown>;
  anchor?: { href: string; offset: number; pages: number; row?: string };
}

// Bounded, tab-local memory. Searches never need to go into web storage or a new URL.
const visits = new WeakMap<QueryClient, Map<string, Visit>>();
function useVisit() {
  const client = useQueryClient();
  const user = useCurrentUser();
  const location = useLocation();
  const key = JSON.stringify([user.id, user.permissions, location.pathname, location.key]);
  let memory = visits.get(client);
  if (!memory) { memory = new Map(); visits.set(client, memory); }
  let visit = memory.get(key);
  if (!visit) {
    visit = { values: new Map() };
    memory.set(key, visit);
    if (memory.size > 40) memory.delete(memory.keys().next().value!);
  }
  return visit;
}

export function useListState<T>(field: string, initial: T) {
  const visit = useVisit();
  const [value, setValue] = useState<T>(() => visit.values.has(field) ? visit.values.get(field) as T : initial);
  useLayoutEffect(() => { visit.values.set(field, value); }, [visit, field, value]);
  return [value, setValue] as const;
}

type PageState = {
  data?: { pages: readonly unknown[] };
  hasNextPage?: boolean;
  isFetching?: boolean;
  error?: unknown;
  fetchNextPage: () => Promise<unknown>;
};

export function useListReturn(list?: PageState) {
  const visit = useVisit();
  const action = useNavigationType();
  const restoring = useRef(action === 'POP' ? visit.anchor : undefined);
  const pages = list?.data?.pages.length ?? 0;
  useEffect(() => {
    const remember = (event: MouseEvent) => {
      if (!(event.target instanceof Element) || event.ctrlKey || event.metaKey || event.button) return;
      const link = event.target.closest<HTMLAnchorElement>('a[href]') ??
        event.target.closest('tr')?.querySelector<HTMLAnchorElement>('a[href]');
      if (link && link.origin === window.location.origin && !link.target) {
        const row = link.closest<HTMLElement>('[data-return-row][id]')?.id;
        visit.anchor = { href: link.href, offset: link.getBoundingClientRect().top, pages, row };
      }
    };
    document.addEventListener('click', remember, true);
    return () => document.removeEventListener('click', remember, true);
  }, [visit, pages]);

  useEffect(() => {
    const target = restoring.current;
    if (!target || list?.error) return;
    if (pages < target.pages && list?.hasNextPage && !list.isFetching) {
      void list.fetchNextPage();
      return;
    }
    const restore = () => {
      const match = Array.from(document.links).find(link => link.href === target.href &&
        (!target.row || link.closest<HTMLElement>('[data-return-row]')?.id === target.row) &&
        !link.closest('nav,header,aside') && link.getClientRects().length);
      if (!match) return;
      restoring.current = undefined;
      cleanup();
      requestAnimationFrame(() => {
        if (!match.isConnected) return;
        match.focus({ preventScroll: true });
        match.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        window.scrollBy(0, match.getBoundingClientRect().top - target.offset);
      });
    };
    const observer = new MutationObserver(restore);
    const cancel = () => { restoring.current = undefined; cleanup(); };
    const timer = window.setTimeout(() => {
      cancel();
      const heading = document.querySelector<HTMLElement>('main h1');
      if (heading) { heading.tabIndex = -1; heading.focus(); }
    }, 8000);
    function cleanup() {
      window.clearTimeout(timer);
      observer.disconnect();
      document.removeEventListener('pointerdown', cancel);
      document.removeEventListener('keydown', cancel);
    }
    document.addEventListener('pointerdown', cancel);
    document.addEventListener('keydown', cancel);
    observer.observe(document.body, { childList: true, subtree: true });
    restore();
    return cleanup;
  }, [list, pages]);
}
