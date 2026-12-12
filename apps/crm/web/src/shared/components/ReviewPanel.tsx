import { useId, useState, type ReactNode } from 'react';
import { Button } from '@fluentui/react-components';
import { ChevronDown16Regular, ChevronRight16Regular } from '@fluentui/react-icons';
import { useReviewStyles } from './useReviewStyles';

/** Opening a review mounts its scoped reads. Closing it stops polling and drops the preview. */
export function ReviewPanel({ title, children }: { title: string; children: ReactNode }) {
  const s = useReviewStyles();
  const id = useId();
  const [open, setOpen] = useState(false);
  return <div className={s.box}>
    <Button appearance="subtle" icon={open ? <ChevronDown16Regular /> : <ChevronRight16Regular />}
      aria-expanded={open} aria-controls={id} onClick={() => setOpen(value => !value)}>{title}</Button>
    <div id={id} hidden={!open}>{open && <div className={s.body}>{children}</div>}</div>
  </div>;
}
