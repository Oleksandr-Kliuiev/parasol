import { useEffect, useRef } from 'react';
import { Button } from '@fluentui/react-components';
import { useTranslation } from 'react-i18next';

function controls(root: HTMLElement | null) {
  return [...root?.closest('form')?.querySelectorAll<HTMLElement>('[data-problem]') ?? []];
}

function reveal(field?: HTMLElement) {
  if (!field) return;
  const target = field.querySelector<HTMLElement>('input:not(:disabled), textarea, select, [role=combobox], button:not(:disabled)') ?? field;
  target.focus({ preventScroll: true });
  field.scrollIntoView?.({ block: 'center', inline: 'nearest' });
}

export function FormIssues({ errors, section, submitted = true }: {
  errors: object; section: string; submitted?: boolean;
}) {
  const { t } = useTranslation();
  const root = useRef<HTMLDivElement>(null);
  const keys = Object.keys(errors);
  useEffect(() => {
    if (!submitted || !Object.keys(errors).length) return;
    const frame = requestAnimationFrame(() => reveal(controls(root.current)[0]));
    return () => cancelAnimationFrame(frame);
  }, [errors, submitted]);
  if (!keys.length) return null;
  return <div role="alert" ref={root} style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', width: '100%' }}>
    <strong>{t('portal.fixFields', { total: keys.length })}</strong>
    {keys.map(key => <Button key={key} size="small" onClick={() => reveal(controls(root.current).find(item => item.dataset.problem === key))}>
      {key === 'components' ? t('catalog.sections.bundle') : t(section + '.fields.' + (key === 'organizationId' ? 'organization' : key), { defaultValue: key })}
    </Button>)}
  </div>;
}
