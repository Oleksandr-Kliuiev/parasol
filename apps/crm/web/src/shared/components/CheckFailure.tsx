import { Button } from '@fluentui/react-components';
import { useTranslation } from 'react-i18next';

export function CheckFailure({ message, retry, updated }: { message: string; retry: () => unknown; updated?: number }) {
  const { t, i18n } = useTranslation();
  return <span role="alert" style={{ display: 'inline-flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', paddingBlock: 6 }}>
    <span>{message} {updated ? t('portal.lastRead', { date: new Date(updated).toLocaleString(i18n.language) }) : null}</span>
    <Button size="small" onClick={() => void retry()}>{t('common.retry')}</Button>
  </span>;
}
