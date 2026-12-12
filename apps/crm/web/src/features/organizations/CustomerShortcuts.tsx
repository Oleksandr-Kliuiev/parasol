import { useEffect, useState } from 'react';
import { Button } from '@fluentui/react-components';
import { Star20Regular, Star20Filled } from '@fluentui/react-icons';
import { useTranslation } from 'react-i18next';
import { useCurrentUser } from '../../auth/CurrentUserContext';
import { AppLink } from '../../shared/components/AppLink';
import { useReviewStyles } from '../../shared/components/useReviewStyles';
import { useOrganization } from './api';

const guid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
function slots(employee: string) {
  return { favorites: 'crm.favorite.v1.' + employee, recent: 'crm.recent.v1.' + employee };
}
function read(key: string): string[] {
  try {
    const storage = key.startsWith('crm.favorite.') ? localStorage : sessionStorage;
    const list: unknown = JSON.parse(storage.getItem(key) ?? '[]');
    if (Array.isArray(list)) return [...new Set(list.filter(id => typeof id === 'string' && guid.test(id)))].slice(0, 5);
  } catch { /* Storage may be disabled. */ }
  return [];
}

export function FavoriteButton({ id }: { id: string }) {
  const { t } = useTranslation();
  const { favorites, recent } = slots(useCurrentUser().id);
  const [pinned, setPinned] = useState(() => read(favorites).includes(id));
  const [problem, setProblem] = useState('');
  useEffect(() => {
    if (!guid.test(id)) return;
    try { sessionStorage.setItem(recent, JSON.stringify([id, ...read(recent).filter(v => v !== id)].slice(0, 5))); }
    catch { /* No recent visits if this tab cannot store them. */ }
  }, [recent, id]);
  return <div>
    <Button size="small" appearance="subtle" aria-pressed={pinned} icon={pinned ? <Star20Filled /> : <Star20Regular />}
      onClick={() => {
        const others = read(favorites).filter(v => v !== id);
        if (!pinned && others.length >= 5) { setProblem('brief.limit'); return; }
        try {
          localStorage.setItem(favorites, JSON.stringify(pinned ? others : [id, ...others]));
          setPinned(!pinned); setProblem('');
        } catch { setProblem('brief.storage'); }
      }}>{t(pinned ? 'brief.unpin' : 'brief.pin')}</Button>
    {problem && <span role="alert">{t(problem)}</span>}
  </div>;
}

function Shortcut({ id, remove }: { id: string; remove?: () => void }) {
  const { t } = useTranslation();
  const query = useOrganization(id);
  const item = query.data?.data;
  return <span>
    {query.isPending ? t('common.loading') : query.isError || item?.id !== id ? t('brief.unknown')
      : <AppLink to={'/organizations/' + id}>{item.name}</AppLink>}
    {remove && <Button size="small" appearance="subtle" onClick={remove}
      aria-label={t('brief.unpin') + (item?.name ? ' · ' + item.name : '')}>{t('brief.unpin')}</Button>}
  </span>;
}

export function CustomerShortcuts() {
  const { t } = useTranslation();
  const s = useReviewStyles();
  const { favorites, recent } = slots(useCurrentUser().id);
  const [ids, setIds] = useState(() => read(favorites));
  const [failed, setFailed] = useState(false);
  const visits = read(recent).filter(id => !ids.includes(id));
  return <>
    {ids.length > 0 && <div className={s.row}><strong>{t('brief.favorites')}</strong>
      {ids.map(id => <Shortcut key={id} id={id} remove={() => {
        const next = read(favorites).filter(v => v !== id);
        try { localStorage.setItem(favorites, JSON.stringify(next)); setIds(next); }
        catch { setFailed(true); }
      }} />)}
    </div>}
    {failed && <span role="alert">{t('brief.storage')}</span>}
    {visits.length > 0 && <div className={s.row}><strong>{t('brief.recent')}</strong>
      {visits.map(id => <Shortcut key={id} id={id} />)}
    </div>}
  </>;
}
