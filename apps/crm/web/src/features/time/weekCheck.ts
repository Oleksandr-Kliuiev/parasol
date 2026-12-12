import { parseHours } from './hours';
import type { RecordingStatus } from './timeRecordings';
import type { TimeEntry } from './types';

export function minuteDifference(value: string, hours: number): number | 'invalid' | null {
  const parsed = parseHours(value);
  if (parsed === null) return null;
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 24) return 'invalid';
  return Math.round(hours * 60) - Math.round(parsed * 60);
}

export function dayMinutes(entries: TimeEntry[]) {
  return entries.reduce((total, entry) => total + Math.round(entry.hours * 60), 0);
}

export function statusForReview(row: RecordingStatus) {
  if (row.uncertain) return 'check';
  if (row.waiting) return 'waiting';
  if (row.recorded) return 'recorded';
  return row.canStart ? 'ready' : null;
}
