import { afterEach, expect, it, vi } from 'vitest';
import { workIntent } from './workIntent';
import { assignCritical } from './assignCritical';
import { minuteDifference, dayMinutes, statusForReview } from '../time/weekCheck';
import { entry } from '../time/timeEntryTestFixture';
import { clockMs, pause, minutesFor } from '../time/useWorkTimer';
import { losses, previousMonth, shadowDifference } from '../reports/reviewMath';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('keeps the full measured duration across a pause, tab sleep and a backwards clock change', () => {
  const running = { id: 'a', day: '2026-12-12', started: 30_000, elapsed: 0 };
  const paused = pause(running, 59_999);
  expect(minutesFor(paused)).toBe(0);
  expect(clockMs(paused, 900_000)).toBe(29_999);
  expect(clockMs({ ...paused, started: 125_000 }, 0)).toBe(29_999);
  expect(minutesFor(pause({ ...paused, started: 125_000 }, 185_001))).toBe(2);
});

it('reconciles a day in minutes entry by entry and does not assume missing input is zero', () => {
  expect(dayMinutes(Array.from({ length: 5 }, () => ({ ...entry, hours: 0.02 })))).toBe(5);
  expect(minuteDifference('', 7.5)).toBeNull();
  expect(minuteDifference('0', 7.5)).toBe(450);
  expect(minuteDifference('7:30', 7.5)).toBe(0);
  expect(minuteDifference('7,5', 7)).toBe(-30);
  expect(minuteDifference('24:01', 8)).toBe('invalid');
  expect(minuteDifference('x', 0)).toBe('invalid');
  const row = { check: null, recorded: true, canStart: false, uncertain: true, waiting: true };
  expect(statusForReview(row)).toBe('check');
  expect(statusForReview({ ...row, uncertain: false })).toBe('waiting');
  expect(statusForReview({ ...row, uncertain: false, waiting: false })).toBe('recorded');
});

it('compares signed monthly values to the øre and excludes uncertain costs and pending revenue', () => {
  expect(previousMonth('2027-01-13')).toBe('2026-12');
  expect(shadowDifference('1 234,05', 1234.06)).toBe(0.01);
  expect(shadowDifference('-10.90', -10.9)).toBe(0);
  expect(shadowDifference('', 5)).toBeNull();
  expect(shadowDifference('1e6', 5)).toBe('invalid');
  expect(shadowDifference('1.001', 5)).toBe('invalid');
  const row = { organizationId: 'a', organizationName: 'Example', revenue: 30, margin: -2.3, costIncomplete: false, hours: 2 };
  expect(losses([row, { ...row, costIncomplete: true }, { ...row, revenue: 0 }, { ...row, margin: 2 }]))
    .toEqual({ known: [row], incomplete: 2, total: -2.3 });
});

it('recognizes local phrases only with permission and treats query fragments as text', () => {
  expect(workIntent('Vis mine opne saker', ['service.read'])?.to).toBe('/tickets?mine=1');
  expect(workIntent('show me my tickets', [])).toBeNull();
  expect(workIntent('saker om VPN&mine=1', ['service.read'])?.to).toBe('/tickets?show=all&search=VPN%26mine%3D1');
  expect(workIntent('kunde Nord', ['customers.read'])?.to).toBe('/organizations?search=Nord');
  expect(workIntent('#702', ['service.read'])?.to).toBe('/tickets?show=all&search=702');
  expect(workIntent('https://example.invalid', ['service.read'])).toBeNull();
});

function ruleFixture(late: boolean) {
  const items = Array.from({ length: 12 }, (_, n) => ({ id: String(n), state: 'Open', severity: 'Critical', organizationId: 'org',
    sourceClosedAt: n === 0 ? '2026-12-01' : null, hidden: n === 1 ? {} : undefined }));
  const writes: unknown[] = [];
  const json = (data: unknown) => new Response(JSON.stringify(data));
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  const fetch = vi.fn(async (url: string, options: RequestInit) => {
    if (url.includes('/alerts?')) return json({ items, reads: [{ complete: true, late, startedAt: '2026-12-12' }] });
    if (url.endsWith('/lookup')) return json({ items: [{ alertId: '2' }] });
    if (url.includes('/preview?')) {
      const id = new URL(url, 'https://example.invalid').searchParams.get('alertId');
      return json({ alert: { ...items[Number(id)], state: id === '3' ? 'Resolved' : 'Open' },
        fingerprint: 'confirmed', canCreate: true, subject: 'Synthetic alert' });
    }
    writes.push(JSON.parse(String(options.body)));
    return json({ status: writes.length === 1 ? 'EXISTING' : 'CREATED' });
  });
  vi.stubGlobal('fetch', fetch);
  return { writes, fetch };
}

it('limits assignments and ignores hidden, closed, changed and existing alerts', async () => {
  const { writes } = ruleFixture(false);
  const onCreated = vi.fn();
  await assignCritical('me', new AbortController().signal, onCreated);
  expect(writes).toHaveLength(5);
  expect(writes[0]).toEqual({ alertId: '4', subject: 'Synthetic alert', assigneeId: 'me',
    dueAt: null, expectedFingerprint: 'confirmed', requireUrgent: true });
  expect(onCreated).toHaveBeenCalledTimes(4);
});

it('refuses stale sources and makes no reads after cancellation', async () => {
  const { fetch, writes } = ruleFixture(true);
  const controller = new AbortController();
  await expect(assignCritical('me', controller.signal, vi.fn())).rejects.toThrow();
  controller.abort();
  await assignCritical('me', controller.signal, vi.fn());
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(writes).toEqual([]);
});
