import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useCurrentUser } from '../../../auth/CurrentUserContext';
import { AlertTaskDialog } from './AlertTaskDialog';
import { AlertTaskDialogContext } from './alertTaskDialogs';
import type { AlertTask } from './alertTasks';

/**
 * Holds the assign dialog of a list of alerts outside its rows. A row is drawn again when the list reloads for a new search or
 * filter, or switches between table and cards, and a dialog inside it would vanish with its answer ("Task created.") while the
 * task was being made. The rows only ask the host to open it (useAlertTaskDialogs).
 */
export function AlertTaskDialogHost({ children }: { children: ReactNode }) {
  const user = useCurrentUser();
  const [alertId, setAlertId] = useState<string | null>(null);
  const [made, setMade] = useState<ReadonlyMap<string, AlertTask>>(() => new Map());
  const madeFor = useRef<string | null>(null);
  const open = useCallback((id: string) => { madeFor.current = null; setAlertId(id); }, []);
  const close = () => setAlertId(null);
  // Fluent can move focus again after the Assign button has been replaced. Follow the
  // link through the dialog's exit, but never pull focus back after another user action.
  useLayoutEffect(() => {
    const id = madeFor.current;
    if (alertId || !id) return;
    let frame: number;
    const stop = () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('keydown', cancel, true);
      document.removeEventListener('pointerdown', cancel, true);
    };
    const cancel = () => { madeFor.current = null; stop(); };
    const until = performance.now() + 300;
    const restore = () => {
      const link = document.querySelector<HTMLElement>(`[data-alert-task="${id}"] a`);
      if (link && document.activeElement !== link) link.focus();
      if (performance.now() < until) frame = requestAnimationFrame(restore);
      // A delayed search may still be replacing the row. Its next render retries
      // the pending return, unless the user has moved on in the meantime.
      else if (link || !document.querySelector('[data-alert-list][aria-busy="true"]')) cancel();
    };
    document.addEventListener('keydown', cancel, true);
    document.addEventListener('pointerdown', cancel, true);
    frame = requestAnimationFrame(restore);
    return stop;
  }, [alertId, children]);
  const value = useMemo(() => ({ open, made }), [open, made]);
  return <AlertTaskDialogContext.Provider value={value}>
    {children}
    {alertId && <AlertTaskDialog key={`${user.id}:${alertId}`} alertId={alertId} onClose={close} onTask={(task) => {
      madeFor.current = alertId;
      setMade((current) => new Map(current).set(alertId, task));
    }} />}
  </AlertTaskDialogContext.Provider>;
}
