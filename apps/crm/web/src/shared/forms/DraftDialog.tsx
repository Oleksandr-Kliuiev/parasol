import { useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { UNSAFE_DataRouterContext, useBlocker } from 'react-router';
import { DialogSurface } from '@fluentui/react-components';
import { useTranslation } from 'react-i18next';
import { Dialog } from '../components/Dialog';
import { ConfirmDialog } from '../components/ConfirmDialog';

interface Props {
  open: boolean;
  onDismiss: () => void;
  children: ReactNode;
  maxWidth?: number;
  dirty?: boolean;
  busy?: boolean;
  onAbandon?: () => void;
}

/** User cancellation goes through this surface. A successful save closes the parent directly. */
export function DraftDialog({ open, onDismiss, children, maxWidth, dirty, busy, onAbandon }: Props) {
  const { t } = useTranslation();
  const router = useContext(UNSAFE_DataRouterContext);
  const [asking, setAsking] = useState(false);
  const [touched, setTouched] = useState(false);
  const lastField = useRef<HTMLElement | null>(null);
  const guard = open && (dirty ?? touched);
  useEffect(() => {
    if (!guard) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [guard]);
  if (!open && (touched || asking)) {
    setTouched(false);
    setAsking(false);
  }
  useEffect(() => { if (!open) lastField.current = null; }, [open]);
  const cancel = () => {
    if (busy || asking) return;
    if (guard) setAsking(true);
    else onDismiss();
  };
  const stay = () => {
    setAsking(false);
    const field = lastField.current;
    requestAnimationFrame(() => field?.isConnected && field.focus());
    window.setTimeout(() => {
      if (field?.isConnected && document.activeElement === document.body) field.focus();
    }, 300);
  };
  return <Dialog open={open} onOpenChange={(_, data) => { if (!data.open) cancel(); }}>
    <DialogSurface style={{ maxWidth }}>
      <div style={{ display: 'contents' }}
      onInputCapture={() => setTouched(true)}
      onChangeCapture={() => setTouched(true)}
      onFocusCapture={event => {
        if (!asking && event.target.matches('input,textarea,select,[role=combobox],[role=switch]')) lastField.current = event.target;
      }}
      onClickCapture={event => {
        if (!(event.target instanceof Element) || asking) return;
        if (event.target.closest('[role=option],[role=switch],[role=checkbox]')) setTouched(true);
        if (event.target.closest('[data-dismiss-draft]')) {
          event.preventDefault();
          event.stopPropagation();
          cancel();
        }
      }}>
        {children}
      </div>
      {guard && router && <DraftBack onAbandon={onAbandon} onStay={stay} />}
      <ConfirmDialog open={asking && open} title={t('forms.unsaved.title')} confirm={t('time.discard')}
        cancel={t('forms.unsaved.stay')} onCancel={stay} onConfirm={() => { setAsking(false); onDismiss(); }}>
        {t('forms.unsaved.body')}
      </ConfirmDialog>
    </DialogSurface>
  </Dialog>;
}

// A successful save may push its detail route in the same tick. Only browser history needs this guard.
function DraftBack({ onAbandon, onStay }: { onAbandon?: () => void; onStay: () => void }) {
  const { t } = useTranslation();
  const blocker = useBlocker(({ historyAction }) => historyAction === 'POP');
  return <ConfirmDialog open={blocker.state === 'blocked'} title={t('forms.unsaved.title')}
    confirm={t('forms.unsaved.leave')} cancel={t('forms.unsaved.stay')}
    onCancel={() => { blocker.reset?.(); onStay(); }}
    onConfirm={() => { onAbandon?.(); blocker.proceed?.(); }}>
    {t('forms.unsaved.body')}
  </ConfirmDialog>;
}
