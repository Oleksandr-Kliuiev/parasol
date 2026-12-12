import { createContext, useCallback, useLayoutEffect, useContext, useEffect, useRef, useState, type RefObject } from 'react';
import { UNSAFE_DataRouterContext } from 'react-router';
import { restoreDraftFocus } from '../../shared/forms/restoreDraftFocus';
import { useUnsavedChanges } from '../../shared/forms/useUnsavedChanges';
import { UnsavedChangesDialog } from '../../shared/forms/UnsavedChangesDialog';
import { TimeNavigation } from './timeNavigation';
import { useTimeReceipt } from './useTimeReceipt';
import { WorkTimer } from './WorkTimer';
import { minutesFor, type Stopwatch, useWorkTimer } from './useWorkTimer';
import { useQueryClient } from '@tanstack/react-query';
import {
  Button,
  Checkbox,
  Combobox,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  Dropdown,
  Field,
  Input,
  MessageBar,
  MessageBarBody,
  Option,
  Switch,
  Text,
  Textarea,
  ToggleButton,
  makeStyles,
  mergeClasses,
  tokens,
  useId,
} from '@fluentui/react-components';
import { useTranslation } from 'react-i18next';
import { api, ApiError } from '../../api/client';
import { ActionConfirmation } from '../actions/ActionDialog';
import { useActionAvailable, useActionFacts } from '../actions/api';
import { Permissions, useCurrentUser } from '../../auth/CurrentUserContext';
import { ConfirmDialog } from '../../shared/components/ConfirmDialog';
import { Dialog } from '../../shared/components/Dialog';
import { ErrorState } from '../../shared/components/ErrorState';
import { useNotify } from '../../shared/components/useNotify';
import { errorMessage } from '../../shared/utils/errors';
import { blankToNull, formatNumber, todayIso } from '../../shared/utils/format';
import { parseHours, roundHours, typedAsMinutes } from './hours';
import { useDialogStyles } from '../contracts/dialogStyles';
import { PowerOfficeTime } from './PowerOfficeTime';
import { TimeOrganizationPicker } from './TimeOrganizationPicker';
import type { Ref } from '../contracts/types';
import { timeKeys } from './api';
import { useTicketCheck } from './ticketCheck';
import { useTimeFormOptions } from './useTimeFormOptions';
import type { TicketWorkRef } from '../activities/taskTicketTypes';
import type { TimeEntry } from './types';

export interface TaskTimeContext { activityId: string | null; organization: Ref; ticket: TicketWorkRef }

/** Hours registered from a ticket's panel (M39): its customer and number filled in, both still the person's to change. */
export interface TicketTimeContext { organization: Ref; ticket: { id: string; externalId: number; title: string } }

const useStyles = makeStyles({
  // Two columns down to small phones: date and hours, work type and project are short and belong side by side.
  form: { gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', '@media (max-width: 359px)': { gridTemplateColumns: 'minmax(0, 1fr)' } },
  // The three yes/no facts of the work on one row of their own, under the fields and above the description.
  flags: {
    gridColumn: '1 / -1',
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: '24px',
    rowGap: '4px',
    minHeight: '42px',
  },
  hint: { marginBottom: '12px' },
  // The combobox puts its input in a 1fr grid column: without this the input's own width pushes the chevron out of a
  // narrow column (two columns on a phone).
  comboInput: { minWidth: 0, width: '100%' },
  manual: { alignSelf: 'start', marginTop: '6px' },
  // The Atera step: the checkbox and its hint, the hint in the tone and size of a field's hint.
  record: { gridColumn: '1 / -1', display: 'grid', rowGap: '2px', justifyItems: 'start' },
  recordHint: { color: tokens.colorNeutralForeground3, fontSize: tokens.fontSizeBase200, lineHeight: tokens.lineHeightBase200 },
  // The hours field with its usual durations under it, in the same grid cell.
  hoursCell: { display: 'grid', gap: '8px', minWidth: 0, alignContent: 'start' },
  durations: { display: 'flex', flexWrap: 'wrap', gap: '6px' },
});

/** The durations most entries use: one tap instead of typing a decimal on a phone keyboard. */
const commonDurations = [0.25, 0.5, 0.75, 1, 2] as const;

interface TimeEntryDialogProps {
  entry?: TimeEntry; defaultDate?: string; taskContext?: TaskTimeContext; ticketContext?: TicketTimeContext; onClose: () => void; onSaved?: (hours: number, id: string, day: string) => void;
  recordedInGo?: boolean;
  /** Hears whether the form holds anything the person typed, so its host can ask before Escape or a click outside drops it. */
  onDirtyChange?: (dirty: boolean) => void;
}

// A nested time form returns to its task on Cancel. Escaping the host closes the whole dialog.
const TimeDraftContext = createContext<{
  cancel: (discard: () => void) => void;
  remember: (field: HTMLElement) => void;
} | null>(null);

/** A successful save bypasses the confirmation used by Cancel, Escape and the backdrop. */
export function TimeEntryDialogHost({ open, onClose, ...props }: Omit<TimeEntryDialogProps, 'onDirtyChange'> & { open: boolean }) {
  return <TimeDraftDialog open={open} onClose={onClose}>
    {(setDirty, close) => <TimeEntryDialog {...props} onClose={close} onDirtyChange={setDirty} />}
  </TimeDraftDialog>;
}

type DraftContent = (setDirty: (value: boolean) => void, close: () => void) => React.ReactNode;

function DraftFields({ render, report, close }: { render: DraftContent; report: (dirty: boolean) => void; close: () => void }) {
  return render(report, close);
}

/** Shared by the standalone form and the task → ticket → time dialog. */
export function TimeDraftDialog({ open, onClose, children }: {
  open: boolean; onClose: () => void; children: DraftContent;
}) {
  const { t } = useTranslation();
  const [dirty, setDirty] = useState(false);
  // Read the latest edit synchronously if Escape follows the last keystroke.
  const dirtyNow = useRef(false);
  const reportDirty = useCallback((value: boolean) => {
    dirtyNow.current = value;
    setDirty(value);
  }, []);
  const surface = useRef<HTMLDivElement>(null);
  const shared = useContext(TimeNavigation);
  const router = useContext(UNSAFE_DataRouterContext);
  const publish = shared?.setTimeDraft;
  useEffect(() => { if (open) publish?.(dirty); }, [open, dirty, publish]);
  useEffect(() => () => publish?.(null), [publish, open]);
  const [discard, setDiscard] = useState<(() => void) | null>(null);
  const close = () => { setDiscard(null); reportDirty(false); onClose(); };
  // "Keep editing" puts the person back in the field they left. Focus re-entering the form is also what makes it the
  // active dialog again: without it the form stays hidden from screen readers after the question closes (Chromium).
  const returnTo = useRef<HTMLElement | null>(null);
  const lastField = useRef<HTMLElement | null>(null);
  const ask = (action = close) => {
    // A backdrop click has already moved focus outside the form when it reaches us.
    returnTo.current = lastField.current?.isConnected ? lastField.current :
      surface.current?.querySelector<HTMLElement>('input:not(:disabled),textarea:not(:disabled),button:not(:disabled)') ?? null;
    setDiscard(() => action);
  };
  const keepEditing = () => {
    setDiscard(null);
    restoreDraftFocus(returnTo.current);
    returnTo.current = null;
  };
  // The question is a dialog nested in the form's own surface: when it closes, the form is the active dialog again (in the
  // accessibility tree and taking input), which a sibling dialog does not give back.
  return (
    <Dialog open={open} onOpenChange={(_, data) => { if (!data.open) { if (dirtyNow.current) ask(); else close(); } }}>
      <DialogSurface ref={surface}>
        <TimeDraftContext.Provider value={{ cancel: ask, remember: field => { lastField.current = field; } }}>
          <DraftFields render={children} report={reportDirty} close={close} />
        </TimeDraftContext.Provider>
        {open && (shared ? <UnsavedChangesDialog blocker={shared.blocker} parentDialog={surface} />
          : router && <TimeGuard dirty={dirty} surface={surface} />)}
        <ConfirmDialog open={discard !== null} title={t('time.discardTitle')} confirm={t('time.discard')} cancel={t('time.keepEditing')}
          onConfirm={() => { setDiscard(null); discard?.(); }} onCancel={keepEditing}>{t('time.discardBody')}</ConfirmDialog>
      </DialogSurface>
    </Dialog>
  );
}

function TimeGuard({ dirty, surface }: { dirty: boolean; surface: RefObject<HTMLDivElement | null> }) {
  const { blocker } = useUnsavedChanges(dirty);
  return <UnsavedChangesDialog blocker={blocker} parentDialog={surface} />;
}

/** Registers or edits manual CRM hours; task context never determines the hours author. */
export function TimeEntryDialog(props: TimeEntryDialogProps) {
  const user = useCurrentUser();
  if (!user.permissions.includes(Permissions.timeOwn) && !user.permissions.includes(Permissions.timeManage)) return null;
  if ((props.taskContext || props.ticketContext) && !user.permissions.includes(Permissions.serviceRead)) return null;
  if (props.taskContext?.activityId && !user.permissions.includes(Permissions.activitiesRead)) return null;
  const scope = JSON.stringify([user.id, [...user.permissions].sort(), props.entry?.id, props.entry?.etag, props.defaultDate, props.taskContext, props.ticketContext]);
  return <TimeEntryForm key={scope} {...props} scope={scope} />;
}

function TimeEntryForm({ entry, recordedInGo, defaultDate, taskContext, ticketContext, onClose, onDirtyChange, onSaved, scope }: TimeEntryDialogProps & { scope: string }) {
  const styles = useDialogStyles();
  const local = useStyles();
  const { t } = useTranslation();
  const user = useCurrentUser();
  const notify = useNotify();
  const client = useQueryClient(); const alive = useRef(false); const submitting = useRef(false);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const [pending, setPending] = useState(false); const [failure, setFailure] = useState<unknown>(null);
  const receipt = useTimeReceipt(!entry);
  const timer = useWorkTimer();
  const [applied, setApplied] = useState<Stopwatch>();
  const { finish } = timer;
  useEffect(() => {
    if (receipt.key && receipt.check.data === true) finish(receipt.key, true);
  }, [finish, receipt.key, receipt.check.data]);
  const notice = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!pending && (failure || receipt.key)) notice.current?.focus(); }, [pending, failure, receipt.key]);
  const host = useContext(TimeDraftContext);
  // Opened from a task or a ticket, the customer and the ticket are filled in: the hours come next.
  // A frame later than the dialog's own first focus, which lands on the first field.
  const hoursInput = useRef<HTMLInputElement>(null); const prefilled = Boolean(taskContext || ticketContext);
  useEffect(() => {
    if (!prefilled) return;
    const frame = requestAnimationFrame(() => hoursInput.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [prefilled]);
  const [organization, setOrganization] = useState<Ref | null>(
    taskContext?.organization ?? ticketContext?.organization ?? (entry ? { id: entry.organizationId, name: entry.organizationName ?? '' } : null),
  );
  const [workDate, setWorkDate] = useState(entry?.workDate ?? defaultDate ?? todayIso());
  const [hours, setHours] = useState(entry ? String(entry.hours) : prefilled ? '' : '1');
  const [workType, setWorkType] = useState(entry?.workType ?? '');
  const workTypeInput = useRef<HTMLInputElement>(null);
  const [billable, setBillable] = useState(entry?.billable ?? true);
  const [onsite, setOnsite] = useState(entry?.onsite ?? false);
  const [afterHours, setAfterHours] = useState(entry?.afterHours ?? false);
  const [description, setDescription] = useState(entry?.description ?? '');
  const [ticket, setTicket] = useState(taskContext ? String(taskContext.ticket.externalId)
    : ticketContext ? String(ticketContext.ticket.externalId) : entry?.externalTicketId ? String(entry.externalTicketId) : '');
  const [ticketId, setTicketId] = useState(taskContext?.ticket.id ?? ticketContext?.ticket.id ?? entry?.ticketId ?? null);
  const [sourceActivityId, setSourceActivityId] = useState(taskContext?.activityId ?? entry?.sourceActivityId ?? null);
  const [ticketTitle, setTicketTitle] = useState(taskContext?.ticket.title ?? ticketContext?.ticket.title ?? entry?.ticketTitle ?? null);
  const [projectId, setProjectId] = useState(entry?.projectId ?? '');
  // M39.3: an entry on an Atera ticket can also be recorded there; once it is saved, the dialog goes on into that confirmation. A saved
  // entry can take that step later, until Atera has its hours (M39).
  const [sendToGo, setSendToGo] = useState(false);
  const [recordInAtera, setRecordInAtera] = useState(false);
  const [recording, setRecording] = useState<{ entryId: string; ticket: number | null } | null>(null);
  // The form as first shown, to know whether the person has typed anything since.
  const draft = JSON.stringify([organization?.id ?? null, workDate, hours, workType, billable, onsite, afterHours, description, ticket, projectId]);
  const [opened] = useState(draft);
  // A saved entry has nothing left to lose: the Atera step that follows never asks before closing.
  const dirty = draft !== opened && recording === null;
  // In the commit of the keystroke itself, so the host knows before the next key (Escape) arrives.
  useLayoutEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);
  // Only the customer's own open projects can take hours; the list is empty until a customer is picked.
  const { workTypes, projects: projectOptions } = useTimeFormOptions(scope, organization?.id);
  const projects = projectOptions.isSuccess && !projectOptions.isFetching ? projectOptions.data : [];

  const [errors, setErrors] = useState<Record<string, string>>({});
  const parsedHours = parseHours(hours);
  const hoursValue = parsedHours === null || Number.isNaN(parsedHours) ? parsedHours : roundHours(parsedHours);
  const ticketValue = ticket.trim() === '' ? null : /^#?[0-9]+$/.test(ticket.trim()) ? Number(ticket.trim().replace(/^#/, '')) : NaN;
  // Each field says what is wrong with it once the person has left it, instead of only disabling Register (WCAG 3.3.1).
  const [left, setLeft] = useState<Record<'hours' | 'ticket' | 'description', boolean>>({ hours: false, ticket: false, description: false });
  const leave = (field: keyof typeof left) => () => setLeft((current) => (current[field] ? current : { ...current, [field]: true }));
  const hoursProblem = hoursValue === null ? 'time.hoursRequired' : Number.isNaN(hoursValue) ? 'time.hoursInvalid'
    : hoursValue <= 0 ? 'time.hoursPositive' : hoursValue > 24 ? 'time.hoursMax' : null;
  const ticketProblem = ticketValue !== null && (!Number.isSafeInteger(ticketValue) || ticketValue <= 0) ? 'time.ticketInvalid' : null;
  const ticketNumber = ticketValue !== null && ticketProblem === null ? ticketValue : null;
  // The number is checked against the customer's saved tickets before anything is saved; a task's ticket is already its own.
  const check = useTicketCheck(organization?.id ?? null, ticketNumber, !taskContext);
  // A saved entry: what Atera already has of it, from the action path (one read, the entry's own).
  const own = !entry || (entry.source === 'Crm' && entry.technicianId === user.id);
  const recordFacts = useActionFacts('atera', 'time-entry', entry && own && entry.externalTicketId !== null ? [[entry.id]] : []);
  const recorded = entry ? recordFacts.facts.get(entry.id) : undefined;
  const inAtera = (recorded?.done ?? 0) > 0;
  const onItsWay = (recorded?.waiting ?? 0) > 0 || (recorded?.uncertain ?? 0) > 0 || Boolean(recorded?.checkId);
  const factsKnown = !entry || entry.externalTicketId === null || recordFacts.known.has(entry.id);
  // Offered for the person's own entry on a ticket Parasoll knows for the customer, not yet in Atera, and only while Atera takes
  // recorded hours (its switches and the person's access).
  const canRecord = useActionAvailable('atera', 'time.record', ticketNumber !== null && check.state === 'found' && own && factsKnown && !inAtera && !onItsWay);
  const checkMessage = check.state === 'found'
    ? t('time.ticketFound', { number: check.ticket.externalId, title: check.ticket.title,
      status: t(`tickets.statuses.${check.ticket.status}`, { defaultValue: check.ticket.status }) })
    : check.state === 'missing' ? t('time.ticketMissing', { number: ticketNumber, organization: organization?.name ?? '' }) : undefined;
  const ticketError = errors.externalTicketId ?? (left.ticket && ticketProblem ? t(ticketProblem) : undefined);
  const canSendToGo = useActionAvailable('poweroffice', 'time.record', !entry && Boolean(organization));
  const recordHint = useId('record-hint');
  const descriptionProblem = taskContext && !description.trim() ? 'time.descriptionRequired' : null;
  const invalid = !organization || hoursProblem !== null || ticketProblem !== null || descriptionProblem !== null;

  const clearTicketContext = () => { setRecordInAtera(false); setTicketId(null); setSourceActivityId(null); setTicketTitle(null); };
  const changeOrganization = (value: Ref | null) => {
    if (value?.id !== organization?.id) { clearTicketContext(); setTicket(''); setProjectId(''); }
    setOrganization(value);
  };

  const submit = async () => {
    if (invalid || submitting.current || receipt.blocked) return;
    submitting.current = true; setPending(true); setFailure(null); setErrors({});
    const clientRequestId = entry ? null : receipt.begin();
    if (clientRequestId && applied && workDate === applied.day && hoursValue === roundHours(minutesFor(applied) / 60))
      timer.reserve(applied, clientRequestId);
    const request = {
      organizationId: organization.id,
      technicianId: entry?.technicianId ?? null,
      workDate,
      hours: hoursValue,
      workType: blankToNull(workType),
      billable,
      onsite,
      afterHours,
      description: blankToNull(description),
      externalTicketId: ticketValue,
      ticketTitle,
      projectId: projectId === '' ? null : projectId,
      ticketId,
      sourceActivityId,
      ...(!entry ? { clientRequestId } : {}),
    };
    try {
      const created = entry ? null : await api.post<{ id: string }>('/api/v1/time/entries', request);
      if (clientRequestId && !created?.data?.id) throw new Error('Missing save receipt');
      if (entry) await api.put(`/api/v1/time/entries/${entry.id}`, request, entry.etag);
      if (clientRequestId) timer.finish(clientRequestId, true);
      if (!alive.current) return;
      if (clientRequestId) receipt.clear(clientRequestId);
      void client.invalidateQueries({ queryKey: timeKeys.all });
      notify(entry ? t('time.saved') : t('time.registered'));
      if (created?.data?.id && canSendToGo && sendToGo) {
        setRecording({ entryId: created.data.id, ticket: null });
        return;
      }
      const saved = created?.data?.id ?? entry?.id;
      if (saved && canRecord && recordInAtera && ticketValue !== null) {
        setRecording({ entryId: saved, ticket: ticketValue });
        return;
      }
      if (hoursValue !== null) onSaved?.(hoursValue, entry?.id ?? created!.data.id, workDate);
      onClose();
    } catch (error) {
      if (alive.current) {
        if (!clientRequestId || !receipt.failed(clientRequestId, error)) {
          if (clientRequestId) timer.finish(clientRequestId, false);
          setFailure(error);
        }
        if (error instanceof ApiError && error.status === 400) setErrors(error.fieldErrors);
      }
    } finally {
      submitting.current = false;
      if (alive.current) setPending(false);
    }
  };

  if (recording) {
    if (recording.ticket === null) return <PowerOfficeTime entryId={recording.entryId} onClose={() => {
      if (hoursValue !== null) onSaved?.(hoursValue, recording.entryId, workDate);
      onClose();
    }} />;
    return <ActionConfirmation
      request={{ system: 'atera', kind: 'time.record', targetType: 'time-entry', targetId: recording.entryId, parameters: {} }}
      title={t('time.recordTitle', { number: `#${recording.ticket}` })} confirm={t('time.recordConfirm')}
      details={<Text block>{t('time.recordSaved')}</Text>} dismiss={t('time.recordSkip')} onClose={() => { if (hoursValue !== null) onSaved?.(hoursValue, recording.entryId, workDate); onClose(); }} />;
  }

  return (
    <form onSubmit={(e) => { e.preventDefault(); void submit(); }} onFocusCapture={event => {
      if (host && event.target.matches('input,select,textarea,[role=combobox]')) host.remember(event.target);
    }}>
      <DialogBody>
        <DialogTitle>{entry ? t('time.editEntry') : t('time.newEntry')}</DialogTitle>
        <DialogContent>
          {taskContext && <Text block className={local.hint}>{t('taskTicket.timeHint')}</Text>}
          <fieldset disabled={pending} className={mergeClasses(styles.grid, local.form)} style={{ border: 0, margin: 0, padding: 0 }}>
            <Field label={t('time.fields.organization')} required className={styles.wide} validationMessage={errors.organizationId}>
              {taskContext ? <Input value={taskContext.organization.name} readOnly /> : <TimeOrganizationPicker value={organization} onChange={changeOrganization} scope={scope} disabled={pending} />}
            </Field>
            <Field label={t('time.fields.workDate')} required validationMessage={errors.workDate}>
              <Input type="date" value={workDate} onChange={(_, d) => setWorkDate(d.value)} />
            </Field>
            <div className={local.hoursCell}>
              <Field label={t('time.fields.hours')} required validationMessage={errors.hours ?? (left.hours && hoursProblem ? t(hoursProblem) : undefined)}
                // Minutes and clock times are saved as hours: the field says how many, before anything is saved.
                hint={hoursProblem === null && typedAsMinutes(hours) ? t('time.hoursEcho', { hours: formatNumber(hoursValue) }) : undefined}>
                <Input ref={hoursInput} inputMode="decimal" value={hours} onChange={(_, d) => { setHours(d.value); setApplied(undefined); }} onBlur={leave('hours')}
                  contentAfter={t('contracts.hoursShort')} />
              </Field>
              <div role="group" aria-label={t('time.commonDurations')} className={local.durations}>
                {commonDurations.map((value) => {
                  const label = value < 1 ? t('time.minutes', { count: value * 60 }) : `${formatNumber(value)} ${t('contracts.hoursShort')}`;
                  return <ToggleButton key={value} size="small" shape="circular" checked={hoursValue === value}
                    onClick={() => { setHours(formatNumber(value)); setApplied(undefined); }}>{label}</ToggleButton>;
                })}
              </div>
            </div>
            {!entry && <div className={styles.wide}><WorkTimer disabled={pending || receipt.blocked} onDuration={clock => {
              setApplied(clock); setHours(minutesFor(clock) + ' min'); setWorkDate(clock.day);
              hoursInput.current?.focus();
            }} /></div>}
            <Field label={t('time.fields.workType')}>
              <Combobox
                ref={workTypeInput}
                freeform
                input={{ className: local.comboInput }}
                value={workType}
                selectedOptions={workType ? [workType] : []}
                onInput={(event) => setWorkType((event.target as HTMLInputElement).value)}
                onOptionSelect={(_, d) => setWorkType(d.optionValue ?? '')}
                // Typed text leaves Fluent's matching option as the active descendant after the list closes, naming an option that
                // is gone (axe aria-valid-attr-value): a closed list names none.
                onOpenChange={(_, d) => { if (!d.open) queueMicrotask(() => workTypeInput.current?.removeAttribute('aria-activedescendant')); }}
              >
                {(workTypes.isSuccess && !workTypes.isFetching ? workTypes.data : []).map((type) => (
                  <Option key={type} value={type}>
                    {type}
                  </Option>
                ))}
              </Combobox>
            </Field>
            {/* FR-PRJ-01: hours on an implementation project are booked to it, so plan against actual stays honest. */}
            <Field label={t('time.fields.project')} hint={projectOptions.isFetching ? t('common.loading') : projectOptions.isSuccess && projects.length === 0 ? t('time.noProjects') : undefined}>
              <Dropdown
                disabled={projects.length === 0 || !projectOptions.isSuccess || projectOptions.isFetching || pending}
                value={projects.find((p) => p.id === projectId)?.name ?? t('time.noProject')}
                selectedOptions={[projectId]}
                onOptionSelect={(_, d) => setProjectId(d.optionValue ?? '')}
              >
                <Option value="">{t('time.noProject')}</Option>
                {projects.map((project) => (
                  <Option key={project.id} value={project.id}>
                    {project.name}
                  </Option>
                ))}
              </Dropdown>
            </Field>
            <Field label={t('time.fields.ticket')} className={styles.wide} hint={t(ticketId && !taskContext ? 'taskTicket.savedEntryHint' : 'time.ticketHint')}
              validationState={ticketError ? 'error' : check.state === 'found' ? 'success' : check.state === 'missing' ? 'warning' : 'none'}
              validationMessage={ticketError ?? checkMessage}>
              <Input inputMode="numeric" value={taskContext ? `#${ticket} · ${taskContext.ticket.title}` : ticket} readOnly={Boolean(taskContext)} onBlur={leave('ticket')}
                onChange={(_, d) => { clearTicketContext(); setTicket(d.value); }} />
              {ticketId && !taskContext && <Button size="small" className={local.manual} onClick={clearTicketContext}>{t('taskTicket.useManual')}</Button>}
            </Field>
            {canSendToGo && <div className={local.record}>
              <Checkbox label={t('portal.goReview')} checked={sendToGo} onChange={(_, d) => {
                setSendToGo(Boolean(d.checked)); setRecordInAtera(false);
              }} />
              <Text className={local.recordHint}>{t('portal.goHint')}</Text>
            </div>}
            {canRecord && <div className={local.record}>
              <Checkbox checked={recordInAtera} onChange={(_, d) => { setRecordInAtera(Boolean(d.checked)); setSendToGo(false); }} label={t('time.recordInAtera')}
                aria-describedby={recordHint} />
              <Text id={recordHint} className={local.recordHint}>{t('time.recordInAteraHint')}</Text>
            </div>}
            {inAtera && <Text className={mergeClasses(local.record, local.recordHint)}>{t('time.alreadyRecorded')}</Text>}
            {recordedInGo && <Text className={mergeClasses(local.record, local.recordHint)}>{t('time.alreadyInGo')}</Text>}
            <div className={local.flags}>
              <Switch label={t('time.fields.billable')} checked={billable} onChange={(_, d) => setBillable(d.checked)} />
              <Switch label={t('time.fields.onsite')} checked={onsite} onChange={(_, d) => setOnsite(d.checked)} />
              <Switch label={t('time.fields.afterHours')} checked={afterHours} onChange={(_, d) => setAfterHours(d.checked)} />
            </div>
            <Field label={t('time.fields.description')} required={Boolean(taskContext)} className={styles.wide}
              validationMessage={errors.description ?? (left.description && descriptionProblem ? t(descriptionProblem) : undefined)}>
              <Textarea value={description} onChange={(_, d) => setDescription(d.value)} onBlur={leave('description')} resize="vertical" />
            </Field>
          </fieldset>
          {workTypes.error && <ErrorState error={workTypes.error} onRetry={() => void workTypes.refetch()} />}
          {projectOptions.error && <ErrorState error={projectOptions.error} onRetry={() => void projectOptions.refetch()} />}
        </DialogContent>
        <DialogActions style={{ flexWrap: 'wrap', maxWidth: '100%', minWidth: 0 }}>
          {!pending && (receipt.key || Boolean(failure)) && <div role="alert" tabIndex={-1} ref={notice}
            style={{ flexBasis: '100%', maxHeight: '28vh', overflowY: 'auto', minWidth: 0 }}>
            <MessageBar layout="multiline" intent={receipt.check.data ? 'success' : 'error'}>
              <MessageBarBody>
                {receipt.key ? <>
                  <Text block>{t(receipt.check.isError ? 'portal.checkFailed' : receipt.check.data ? 'portal.timeFound'
                    : receipt.check.data === false ? 'portal.timeMissing' : 'portal.timeUnknown')}</Text>
                  {receipt.check.data !== true && <Button size="small" disabled={receipt.check.isFetching}
                    onClick={() => void receipt.check.refetch()}>{t('portal.timeCheck')}</Button>}
                  {receipt.check.isSuccess && !receipt.check.isFetching && <Button size="small" onClick={() => {
                    if (receipt.key) timer.finish(receipt.key, receipt.check.data === true);
                    receipt.separate(); hoursInput.current?.focus();
                  }}>{t('portal.timeDifferent')}</Button>}
                </> : errorMessage(failure, t)}
              </MessageBarBody>
            </MessageBar>
          </div>}
          <Button onClick={() => dirty && host ? host.cancel(onClose) : onClose()}>
            {t('common.cancel')}
          </Button>
          <Button appearance="primary" type="submit" disabled={invalid || pending || receipt.blocked} disabledFocusable={pending}>
            {entry ? t('common.save') : t('time.register')}
          </Button>
        </DialogActions>
      </DialogBody>
    </form>
  );
}
