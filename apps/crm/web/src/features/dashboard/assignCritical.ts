import { api, query } from '../../api/client';
import { alertsFreshness } from '../service/alerts/alertReads';
import { createAlertTask, type AlertTaskPreview } from '../service/alerts/alertTasks';
import type { AlertPage } from '../service/types';

// A run is deliberately bounded. Stop on a gap, changed source or ambiguous result, never retry a write blindly.
export async function assignCritical(employee: string, signal: AbortSignal, created: () => void) {
  const active = () => !signal.aborted && document.visibilityState === 'visible';
  if (!active()) return;
  const page = (await api.get<AlertPage>('/api/v1/service/alerts?severity=Critical&limit=25', signal)).data;
  if (alertsFreshness(page.reads) !== 'complete' || page.reads.some(read => !read.startedAt)) throw new Error('Incomplete sources');
  const open = page.items.filter(row => row.state === 'Open' && row.severity === 'Critical' && !row.sourceClosedAt &&
    !row.resolvedAt && !row.hidden).slice(0, 25);
  if (!open.length || !active()) return;
  const base = '/api/v1/activities/source-tasks';
  const { data } = await api.post<{ items: { alertId: string }[] }>(base + '/lookup', { alertIds: open.map(row => row.id) });
  const linked = new Set(data.items.map(row => row.alertId));
  let attempts = 0;
  for (const row of open) {
    if (!active() || attempts === 5) return;
    if (linked.has(row.id)) continue;
    const preview = (await api.get<AlertTaskPreview>(base + '/preview' + query({ alertId: row.id }), signal)).data;
    const current = preview.alert;
    if (!active()) return;
    if (!preview.canCreate || preview.task || current.id !== row.id || current.organizationId !== row.organizationId ||
        current.severity !== 'Critical' || current.state !== 'Open' || current.resolvedAt || !preview.fingerprint) continue;
    attempts++;
    const result = await createAlertTask({ alertId: row.id, assigneeId: employee, dueAt: null,
      subject: preview.subject, expectedFingerprint: preview.fingerprint, requireUrgent: true });
    if (result.status === 'CREATED') created();
    else if (result.status !== 'EXISTING') throw new Error('Unconfirmed result');
  }
}
