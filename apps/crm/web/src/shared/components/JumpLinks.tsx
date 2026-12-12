import { Button } from '@fluentui/react-components';
import { useTranslation } from 'react-i18next';
import { jumpBack, jumpTo } from '../utils/jumpTo';

export function JumpLinks({ links }: { links: Record<string, string> }) {
  return <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', paddingBlock: 8 }}>
    {Object.entries(links).map(([id, label]) => <Button size="small" key={id} data-jump-to={id} onClick={() => jumpTo(id)}>{label}</Button>)}
  </div>;
}

export function JumpBack({ id }: { id: string }) {
  const { t } = useTranslation();
  return <Button size="small" appearance="subtle" onClick={() => jumpBack(id)}>{t('portal.backToOverview')}</Button>;
}
