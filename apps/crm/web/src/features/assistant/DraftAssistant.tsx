import { useRef, useState } from 'react';
import { Button, Field, Select, Text, Textarea, makeStyles, tokens } from '@fluentui/react-components';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api } from '../../api/client';
import { useCurrentUser, Permissions } from '../../auth/CurrentUserContext';

const useStyles = makeStyles({
  box: { display: 'grid', gap: '10px', minWidth: 0, padding: '12px', backgroundColor: tokens.colorNeutralBackground2, borderRadius: '12px' },
  row: { display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'end' },
  draft: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', margin: 0, userSelect: 'text' },
});

type Mode = 'brief' | 'summary' | 'work' | 'reply';
type Props = { text: string; modes: Mode[]; onReply?: (draft: string) => void };
const providers = ['OpenAI', 'Anthropic'] as const;

export function DraftAssistant(props: Props) {
  const user = useCurrentUser();
  const [open, setOpen] = useState(false);
  const { t } = useTranslation();
  if (!user.permissions.includes(Permissions.serviceRead)) return null;
  return <div>
    <Button size="small" aria-expanded={open} onClick={() => setOpen(value => !value)}>{t('assist.title')}</Button>
    {open && <Review key={JSON.stringify([user.id, user.permissions])} {...props} />}
  </div>;
}

function Review({ text, modes, onReply }: Props) {
  const styles = useStyles(); const { t, i18n } = useTranslation(); const user = useCurrentUser();
  const options = useQuery({
    queryKey: ['assistant', 'providers', user.id, user.permissions], retry: false, gcTime: 0, refetchOnWindowFocus: false,
    queryFn: async ({ signal }) => {
      const result = (await api.get<unknown>('/api/v1/assistant/providers', signal)).data;
      return providers.filter(p => Array.isArray(result) && result.includes(p));
    },
  });
  const [chosen, setChosen] = useState('');
  const provider = options.data?.find(p => p === chosen) ?? options.data?.[0];
  const [mode, setMode] = useState<Mode>(modes[0]!);
  const [language, setLanguage] = useState(i18n.language.startsWith('nn') ? 'nn' : i18n.language.startsWith('en') ? 'en' : 'nb');
  const [input, setInput] = useState(() => text.slice(-6000));
  const [reply, setReply] = useState('');
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const busy = useRef(false);
  const request = async () => {
    if (!provider || !input.trim() || busy.current || input.length > 6000) return;
    setReply(''); setPending(true); setFailed(false); busy.current = true;
    try {
      const { data } = await api.post<{ text: string }>('/api/v1/assistant/draft',
        { provider, task: mode, language, text: input, confirmed: true });
      if (!data?.text?.trim()) throw new Error();
      setReply(data.text);
    } catch { setFailed(true); }
    finally { busy.current = false; setPending(false); }
  };
  if (options.isPending) return <Text role="status">{t('common.loading')}</Text>;
  if (options.isError || !provider) return <div role="status">
    <Text>{t(options.isError ? 'assist.failed' : 'assist.unavailable')}</Text>
    <Button size="small" onClick={() => void options.refetch()}>{t('common.retry')}</Button>
  </div>;
  return <div className={styles.box}>
    <div className={styles.row}>
      <Field label={t('assist.provider')}><Select disabled={pending} value={provider} onChange={(_, v) => { setChosen(v.value); setReply(''); }}>
        {options.data?.map(p => <option key={p}>{p}</option>)}
      </Select></Field>
      <Field label={t('assist.purpose')}><Select disabled={pending} value={mode} onChange={(_, v) => { setMode(v.value as Mode); setReply(''); }}>
        {modes.map(m => <option key={m} value={m}>{t(`assist.${m}`)}</option>)}
      </Select></Field>
      <Field label={t('assist.language')}><Select disabled={pending} value={language} onChange={(_, v) => { setLanguage(v.value); setReply(''); }}>
        <option value="nb">Bokmål</option><option value="nn">Nynorsk</option><option value="en">English</option>
      </Select></Field>
    </div>
    <Field label={t('assist.input')} hint={t('assist.privacy', { provider })}>
      <Textarea value={input} disabled={pending} rows={5} resize="vertical" maxLength={6000}
        onChange={(_, v) => { setInput(v.value); setReply(''); }} />
    </Field>
    <Button disabled={pending || !input.trim()} onClick={() => void request()}>
      {pending ? t('common.loading') : t('assist.send', { provider })}
    </Button>
    {failed && <Text role="alert">{t('assist.failed')}</Text>}
    {reply && <>
      <Text weight="semibold" role="status">{t('assist.verify')}</Text>
      <p className={styles.draft}>{reply}</p>
      {mode === 'reply' && onReply && <Button onClick={() => onReply(reply)}>{t('assist.insert')}</Button>}
    </>}
  </div>;
}
