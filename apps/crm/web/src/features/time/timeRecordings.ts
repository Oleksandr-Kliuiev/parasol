import { useActionAvailability, useActionFacts } from '../actions/api';
import type { TimeEntry } from './types';

export type TimeSystem = 'atera' | 'poweroffice';
export interface RecordingCheck {
  id: string;
  system: TimeSystem;
  entryId: string;
}

export interface RecordingStatus {
  recorded: boolean;
  waiting: boolean;
  uncertain: boolean;
  check: RecordingCheck | null;
  canStart: boolean;
}

/** One lookup per 50 own entries. A missing result means "no history" only for a successful batch. */
function useRecordingStatus(system: TimeSystem, ids: string[]) {
  const access = useActionAvailability(system, 'time.record', ids.length > 0);
  // Atera history remains useful when writes are paused. An unconfigured Go integration stays out of the page.
  const enabled = system === 'atera' || access.available;
  const lookup = useActionFacts(system, 'time-entry', enabled ? [ids] : []);
  const rows = new Map<string, RecordingStatus>();
  if (enabled) for (const entryId of ids) {
    const facts = lookup.facts.get(entryId);
    const recorded = (facts?.done ?? 0) > 0;
    const waiting = (facts?.waiting ?? 0) > 0;
    const uncertain = (facts?.uncertain ?? 0) > 0 || Boolean(facts?.checkId);
    rows.set(entryId, {
      recorded, waiting, uncertain,
      check: facts?.checkId ? { id: facts.checkId, entryId, system } : null,
      canStart: access.available && lookup.known.has(entryId) && !recorded && !waiting && !uncertain,
    });
  }
  return {
    system, rows, failed: lookup.failed || access.failed, loading: lookup.loading,
    retry() {
      if (access.failed) void access.retry();
      lookup.retry();
    },
  };
}

export function useTimeRecordings(entries: TimeEntry[], employeeId: string) {
  const own = entries.filter(entry => entry.source === 'Crm' && entry.technicianId === employeeId);
  const atera = useRecordingStatus('atera', own.filter(entry => entry.externalTicketId !== null).map(entry => entry.id));
  const go = useRecordingStatus('poweroffice', own.map(entry => entry.id));
  return { atera, go };
}

export type WeekRecordings = ReturnType<typeof useTimeRecordings>;
