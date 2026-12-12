import { useEffect, useRef, type RefObject } from 'react';
import { Button, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle } from '@fluentui/react-components';
import { Dialog } from '../components/Dialog';
import { useTranslation } from 'react-i18next';
import type { useUnsavedChanges } from './useUnsavedChanges';

export function UnsavedChangesDialog({ blocker, parentDialog }: {
  blocker: ReturnType<typeof useUnsavedChanges>['blocker'];
  parentDialog?: RefObject<HTMLElement | null>;
}) {
  const { t } = useTranslation();
  // The dialog is opened by navigation, not by a trigger, so it cannot return focus by itself: remember where it was.
  const origin = useRef<HTMLElement | null>(null);
  const wasBlocked = useRef(false);
  useEffect(() => {
    // Return to the form's own surface, including a drawer when the question is nested.
    const track = (event: FocusEvent) => {
      if (!(event.target instanceof HTMLElement)) return;
      const dialog = event.target.closest('[role=dialog], [role=alertdialog]');
      if (dialog === (parentDialog?.current ?? null)) origin.current = event.target;
    };
    document.addEventListener('focusin', track);
    return () => document.removeEventListener('focusin', track);
  }, [parentDialog]);
  useEffect(() => {
    if (blocker.state === 'blocked') {
      wasBlocked.current = true;
      return;
    }
    if (wasBlocked.current) {
      // The user stayed: give the dialog's own focus handling a moment to finish, then go back to where they were.
      wasBlocked.current = false;
      const timer = setTimeout(() => origin.current?.focus(), 50);
      return () => clearTimeout(timer);
    }
  }, [blocker.state]);
  return (
    <Dialog open={blocker.state === 'blocked'} modalType="alert">
      <DialogSurface>
        <DialogBody>
          <DialogTitle>{t('forms.unsaved.title')}</DialogTitle>
          <DialogContent>{t('forms.unsaved.body')}</DialogContent>
          <DialogActions>
            <Button appearance="primary" onClick={() => blocker.state === 'blocked' && blocker.reset()}>
              {t('forms.unsaved.stay')}
            </Button>
            <Button onClick={() => blocker.state === 'blocked' && blocker.proceed()}>{t('forms.unsaved.leave')}</Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}
