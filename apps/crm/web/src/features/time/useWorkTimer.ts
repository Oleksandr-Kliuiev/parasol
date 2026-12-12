import { useSyncExternalStore } from 'react';
import { useCurrentUser } from '../../auth/CurrentUserContext';

export type Stopwatch = {
  id: string; day: string; elapsed: number; started: number | null; receipt?: string;
};

export function clockMs(timer: Stopwatch, now: number) {
  return timer.elapsed + (timer.started === null ? 0 : Math.max(0, now - timer.started));
}

export function pause(timer: Stopwatch, now: number): Stopwatch {
  return { ...timer, elapsed: clockMs(timer, now), started: null };
}

export function minutesFor(timer: Stopwatch) {
  return Math.round(timer.elapsed / 60_000);
}

// Only clock values and opaque IDs in this tab. A timer never knows the ticket, customer or description.
const stores = new Map<string, ReturnType<typeof createClock>>();
function createClock(key: string) {
  let value: Stopwatch | null = null;
  try {
    const stored = JSON.parse(sessionStorage.getItem(key) ?? 'null') as Stopwatch | null;
    if (stored && typeof stored.id === 'string' && /^\d{4}-\d\d-\d\d$/.test(stored.day) &&
        Number.isSafeInteger(stored.elapsed) && stored.elapsed >= 0 &&
        (stored.started === null || Number.isSafeInteger(stored.started) && stored.started >= 0) &&
        (stored.receipt === undefined || typeof stored.receipt === 'string')) value = stored;
  } catch { /* Storage blocked, or invalid. */ }
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
    put(next: Stopwatch | null) {
      value = next;
      try {
        if (next) sessionStorage.setItem(key, JSON.stringify(next));
        else sessionStorage.removeItem(key);
      } catch { /* The clock remains available during navigation in the current page. */ }
      listeners.forEach(fn => fn());
    },
  };
}

export function useWorkTimer() {
  const user = useCurrentUser();
  const key = 'crm.stopwatch.v1.' + user.id;
  let store = stores.get(key);
  if (!store) { store = createClock(key); stores.set(key, store); }
  const clock = store;
  const timer = useSyncExternalStore(clock.subscribe, clock.get);
  return { timer, put: clock.put,
    reserve(applied: Stopwatch | undefined, key: string) {
      const current = clock.get();
      if (applied && current && current.id === applied.id && current.elapsed === applied.elapsed &&
          current.started === null && !current.receipt) clock.put({ ...current, receipt: key });
    },
    finish(key: string, saved: boolean) {
      const current = clock.get();
      if (current?.receipt === key) clock.put(saved ? null : { ...current, receipt: undefined });
    },
  };
}
