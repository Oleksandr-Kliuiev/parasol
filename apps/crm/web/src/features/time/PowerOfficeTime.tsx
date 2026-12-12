import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button, DialogActions, DialogBody, DialogContent, DialogTitle, Field, Input, Select,
  Spinner, Text, Textarea, makeStyles, tokens } from '@fluentui/react-components';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { api, query } from '../../api/client';
import { useCurrentUser } from '../../auth/CurrentUserContext';
import { DraftDialog } from '../../shared/forms/DraftDialog';
import { useAllTimeEntries } from './api';
import { formatDate, formatNumber } from '../../shared/utils/format';
import { ActionConfirmation } from '../actions/ActionDialog';
import { ActionList } from '../actions/ActionLog';

interface Activity {
  id: number; name: string; requiresProject: boolean; requiresExternalComment: boolean; requiresInternalComment: boolean;
}
interface Reply {
  error?: string; login?: string; activities?: Activity[]; projects?: { id: number; name: string }[];
  workDate?: string; preview?: string; reviewId?: string;
}

const useStyles = makeStyles({
  form: { display: 'grid', gap: '14px', minWidth: 0 },
  project: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: '8px', minWidth: 0 },
  projectInput: { minWidth: 0, width: '100%' },
  preview: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', padding: '14px', backgroundColor: tokens.colorNeutralBackground2,
    borderRadius: '10px', lineHeight: '1.5' },
  error: { color: tokens.colorPaletteRedForeground1 },
});

const isEntryId = (id: string) => /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id);
const base = (id: string) => '/api/v1/time/poweroffice/' + encodeURIComponent(id) + '/';

export function PowerOfficeDialog({ selected, clear, onLocate }: { selected: string | null; clear: () => void; onLocate?: (date: string) => void }) {
  const [params, setParams] = useSearchParams();
  const returned = params.get('powerOffice');
  const entry = returned || selected;
  const user = useCurrentUser();
  const [edited, setEdited] = useState(false);
  const abandon = () => {
    if (returned && isEntryId(returned)) void api.post(base(returned) + 'cancel').catch(() => undefined);
  };
  const close = () => {
    setEdited(false);
    if (entry) window.setTimeout(() => {
      const row = document.getElementById('go-' + entry);
      row?.focus();
      row?.scrollIntoView?.({ block: 'center' });
    }, 300);
    if (returned) {
      // Closing the review with Escape or the backdrop must release the same grant as Cancel.
      // The BFF protects already accepted commands until the worker has consumed their review.
      abandon();
      const next = new URLSearchParams(params); next.delete('powerOffice'); setParams(next, { replace: true });
    }
    clear();
  };
  return <DraftDialog open={Boolean(entry)} dirty={edited} onAbandon={abandon} onDismiss={close}>
    {entry && <PowerOfficeTime key={user.id + entry} entryId={entry} resume={Boolean(returned)}
      onLocate={onLocate} onEdited={setEdited} onClose={close} />}
  </DraftDialog>;
}

/** Explicit, employee-initiated flow. The authorization code returns to the BFF and never to React. */
export function PowerOfficeTime({ entryId, resume, onClose, onLocate, onEdited }: {
  entryId: string; resume?: boolean; onClose: () => void; onLocate?: (date: string) => void; onEdited?: (value: boolean) => void;
}) {
  const { t } = useTranslation(); const styles = useStyles();
  const user = useCurrentUser();
  const [activityId, setActivity] = useState('');
  const [projectId, setProject] = useState('');
  const [search, setSearch] = useState('');
  const [projects, setProjects] = useState<Reply['projects']>();
  const [comment, setComment] = useState('');
  const [internal, setInternal] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const active = useRef(false);
  const [review, setReview] = useState<{ preview: string; id: string } | null>(null);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const validId = isEntryId(entryId);
  const choices = useQuery({
    queryKey: ['go-time', user.id, entryId], enabled: Boolean(validId && resume && !review),
    queryFn: async () => (await api.post<Reply>(base(entryId) + 'choices')).data,
    staleTime: Infinity, gcTime: 0, retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false,
  });
  const day = choices.data?.workDate;
  useEffect(() => { if (day) onLocate?.(day); }, [day, onLocate]);
  const rows = useAllTimeEntries({ from: day, to: day, mine: true }, Boolean(day));
  const row = rows.data?.items.find(item => item.id === entryId);
  const activities = choices.data?.activities;
  const activity = activities?.find(item => String(item.id) === activityId);
  const invalid = !activity || (activity.requiresProject && !projectId) || (activity.requiresExternalComment && !comment.trim())
    || (activity.requiresInternalComment && !internal.trim());
  const run = async (step: 'start' | 'prepare' | 'choices') => {
    if (busy || !validId) return;
    setBusy(true); setError(null);
    try {
      const body = step === 'prepare' ? { activityId: Number(activityId), projectId: projectId ? Number(projectId) : null,
        comment: comment.trim() || null, internalComment: internal.trim() || null } : undefined;
      const result = (await api.post<Reply>(base(entryId) + step + (step === 'choices' ? query({ search: search.trim() }) : ''), body)).data;
      if (!active.current) return;
      if (result.error) setError(result.error);
      else if (step === 'start' && result.login) {
        const target = new URL(result.login);
        if (target.origin !== 'https://pogo-mcp-prod.oauth.connect.visma.com' || target.pathname !== '/connect/authorize') throw new Error();
        window.location.assign(target.href);
      } else if (step === 'choices' && result.projects) {
        setProjects(result.projects); setProject('');
      } else if (step === 'prepare' && result.reviewId && result.preview) setReview({ id: result.reviewId, preview: result.preview });
      else setError('unavailable');
    } catch { setError('unavailable'); }
    finally { if (active.current) setBusy(false); }
  };
  if (review) return <ActionConfirmation
    request={{ system: 'poweroffice', kind: 'time.record', targetType: 'time-entry', targetId: entryId, parameters: { reviewId: review.id } }}
    onAccepted={() => onEdited?.(false)}
    title={t('portal.goTitle')} confirm={t('portal.goSend')} dismiss={t('common.cancel')} onClose={onClose}
    details={<><Text block>{t('portal.goCheck')}</Text><div className={styles.preview}>{review.preview}</div></>} />;
  const problem = !validId ? 'identity' : error ?? choices.data?.error ?? (choices.isError ? 'unavailable' : null);
  const ready = activities && day && row && !rows.isError && (!problem || problem === 'invalid');
  return <DialogBody>
    <DialogTitle>{t('portal.goTitle')}</DialogTitle>
    <DialogContent>
      <div className={styles.form}>
        {activities && !day && <Text role="alert">{t('portal.checkFailed')}</Text>}
        {day && (row && !rows.isError ? <strong>{row.organizationName} · {formatDate(row.workDate)} · {formatNumber(row.hours)} {t('contracts.hoursShort')}
          {row.externalTicketId ? ' · #' + row.externalTicketId : null}</strong>
          : rows.isPending ? <Spinner label={t('common.loading')} /> : <div role="alert">{t('portal.checkFailed')}
            <Button onClick={() => void rows.refetch()}>{t('common.retry')}</Button></div>)}
        {ready ? <Text>{t('portal.goReady')}</Text> : !resume && validId && !problem && !choices.isFetching && <Text>{t('portal.goSaved')}</Text>}
        {problem === 'already' && <ActionList filters={{ system: 'poweroffice', targetType: 'time-entry', targetId: entryId }}
          empty={t('portal.goError_already')} limit={5} />}
        {problem && <Text className={styles.error} role="alert">{t('portal.goError_' + problem, { defaultValue: t('portal.goError_unavailable') })}</Text>}
        {choices.isFetching && <Spinner size="small" label={t('common.loading')} />}
        {ready && <>
          <Field label={t('portal.goActivity')} required>
            <Select value={activityId} onChange={(_, d) => setActivity(d.value)}>
              <option value="">{t('portal.goPick')}</option>
              {activities.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
            </Select>
          </Field>
          <Field label={t('portal.goProject')} required={activity?.requiresProject}>
            <div className={styles.project}>
              <Input className={styles.projectInput} aria-label={t('portal.goProject')} maxLength={120} value={search} onChange={(_, d) => {
                setSearch(d.value); setProject(''); setProjects(undefined);
              }} />
              <Button disabled={!search.trim() || busy} onClick={() => void run('choices')}>{t('portal.goFind')}</Button>
            </div>
          </Field>
          {projects && (projects.length ? <Select aria-label={t('portal.goChooseProject')} value={projectId} onChange={(_, d) => setProject(d.value)}>
            <option value="">{t('portal.goPick')}</option>
            {projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
          </Select> : <Text role="status">{t('portal.goNoProject')}</Text>)}
          <Field label={t('portal.goPublic')} required={activity?.requiresExternalComment}>
            <Textarea value={comment} maxLength={1000} onChange={(_, d) => { setComment(d.value); onEdited?.(Boolean(d.value || internal)); }} />
          </Field>
          <Field label={t('portal.goInternal')} required={activity?.requiresInternalComment}>
            <Textarea value={internal} maxLength={1000} onChange={(_, d) => { setInternal(d.value); onEdited?.(Boolean(d.value || comment)); }} />
          </Field>
        </>}
      </div>
    </DialogContent>
    <DialogActions style={{ flexWrap: 'wrap' }}>
      <Button data-dismiss-draft="" onClick={onClose}>{t('common.cancel')}</Button>
      {ready ? <Button appearance="primary" disabled={invalid || busy} onClick={() => void run('prepare')}>{t('portal.goPrepare')}</Button>
        : validId && !choices.isFetching && !day && problem !== 'already' && problem !== 'unlinked' &&
        <Button appearance="primary" disabled={busy} onClick={() => void run('start')}>{t('portal.goLogin')}</Button>}
    </DialogActions>
  </DialogBody>;
}
