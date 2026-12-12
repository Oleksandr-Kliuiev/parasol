import { afterEach, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { page, renderRoutes, testUser } from '../../test/renderWithProviders';
import { todayIso } from '../../shared/utils/format';
import { TimesheetPage } from './TimesheetPage';
import { useTimeRecordings } from './timeRecordings';
import { entry as base } from './timeEntryTestFixture';
import type { TimeEntry } from './types';

afterEach(() => vi.unstubAllGlobals());

// M39: hours saved in Parasoll without Atera are recorded there later from the row's menu of My timesheet; what Atera has of the
// week's entries is read in one lookup.
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const today = todayIso();
const row = (id: string, changes: Partial<TimeEntry>): TimeEntry => ({
  ...base, id, technicianId: 'u1', workDate: today, ticketId: null, sourceActivityId: null, ticketTitle: null, ...changes,
});
const waiting = row('entry-waiting', { externalTicketId: 4711, hours: 1.5, description: 'Not in Atera yet' });
const recorded = row('entry-recorded', { externalTicketId: 4712, hours: 2, description: 'Already in Atera', status: 'Approved' });
const unclear = row('entry-unclear', { externalTicketId: 4713, hours: 0.5, description: 'Unclear recording' });
const noTicket = row('entry-no-ticket', { externalTicketId: null, hours: 1, description: 'No ticket' });
const fromAtera = row('entry-atera', { source: 'Atera', externalTicketId: 4714, hours: 0.25, description: 'Came from Atera' });
const uncertainAction = {
  id: 'action-unclear', system: 'atera', kind: 'time.record', level: 'Standard', targetType: 'time-entry', targetId: unclear.id, targetName: '0.5 h · #4713',
  organizationId: 'customer-one', organizationName: 'Synthetic customer', parameters: { ticket: 4713 }, reason: null, status: 'Uncertain',
  outcomeCode: 'VND_NO_ANSWER', outcome: 'No answer.', reference: null, attempts: 5, requestedBy: 'u1', requestedByName: 'Kari Nordmann',
  requestedAt: '2026-10-21T10:00:00Z', notBefore: '2026-10-21T10:00:00Z', startedAt: null, completedAt: '2026-10-21T10:30:00Z', closedBy: null,
  closedByName: null, closedAt: null, closeReason: null, ticketId: 'ticket-4713', vendorUrl: 'https://atera.example/ticket/4713', etag: '"1"',
};

const server = () => vi.fn(async (url: string, init: RequestInit = {}) => {
  if (url.startsWith('/api/v1/time/entries?')) return json({
    items: [waiting, recorded, unclear, noTicket, fromAtera], nextCursor: null, totalCount: 5, periodClosed: false,
    summary: { hours: 5.25, billableHours: 5.25, approvedHours: 2, newHours: 3.25 },
  });
  if (url === '/api/v1/actions/lookup') return json({ items: [
    { targetId: recorded.id, waiting: 0, done: 1, uncertain: 0, checkId: null },
    { targetId: unclear.id, waiting: 0, done: 0, uncertain: 1, checkId: uncertainAction.id },
  ] });
  if (url === '/api/v1/actions/kinds?system=atera') return json([{ system: 'atera', kind: 'time.record', targetType: 'time-entry', level: 'Standard', simulated: false, limitedToCustomers: false }]);
  if (url === '/api/v1/actions/preview' && init.method === 'POST') return json({
    previewToken: 'token', expiresAt: null, system: 'atera', kind: 'time.record', level: 'Standard',
    target: { type: 'time-entry', id: waiting.id, name: '1.5 h · #4711', organizationId: 'customer-one', organizationName: 'Synthetic customer', externalCustomerId: '17', url: null },
    effects: [{ code: 'VND_EFFECT_TIME_NO_DOUBLE', values: {} }], block: null,
    confirmation: { reason: false, typedName: false, freshSignIn: false, holdSeconds: 0 }, simulated: false, paused: false,
  });
  if (url === `/api/v1/actions/${uncertainAction.id}`) return json(uncertainAction);
  return json({ items: [], nextCursor: null, totalCount: 0 });
});

const itemOf = (description: string) => screen.getByText(description).closest('li')!;

it('keeps a verified group available and retries only a malformed group beyond the 50-entry boundary', async () => {
  const entries = Array.from({ length: 51 }, (_, index) => ({ ...waiting, id: 'entry-' + index }));
  const batches: number[] = [];
  const fetch = server();
  const original = fetch.getMockImplementation()!;
  fetch.mockImplementation(async (url, init) => {
    if (url !== '/api/v1/actions/lookup') return original(url, init);
    const ids = JSON.parse(String(init?.body)).targetIds as string[];
    batches.push(ids.length);
    if (ids.length === 1 && batches.filter(n => n === 1).length === 1) return json({ items: [{ targetId: 'unexpected' }] });
    return json({ items: [] });
  });
  vi.stubGlobal('fetch', fetch);
  function Week() {
    const { atera } = useTimeRecordings(entries, 'u1');
    return <>
      <output>{[...atera.rows.values()].filter(item => item.canStart).length} available</output>
      {atera.failed && <button onClick={atera.retry}>Read again</button>}
    </>;
  }
  renderRoutes([page(<Week />)], '/', testUser(['time.own']));
  expect(await screen.findByText('50 available')).toBeVisible();
  await userEvent.click(await screen.findByRole('button', { name: 'Read again' }));
  expect(await screen.findByText('51 available')).toBeVisible();
  expect(batches).toEqual([50, 1, 1]);
});

it('records hours saved without Atera later from the row menu, and marks what Atera already has', async () => {
  const fetch = server(); vi.stubGlobal('fetch', fetch);
  renderRoutes([page(<TimesheetPage />)], '/', testUser(['time.own', 'service.read']));
  await screen.findByText('Not in Atera yet');
  // One lookup for the week's own entries on a ticket: neither the entry without a ticket nor the one from Atera.
  await waitFor(() => expect(fetch.mock.calls.filter(([url]) => url === '/api/v1/actions/lookup')).toHaveLength(1));
  const lookup = JSON.parse(fetch.mock.calls.find(([url]) => url === '/api/v1/actions/lookup')![1]!.body as string);
  expect(lookup).toEqual({ system: 'atera', targetType: 'time-entry', targetIds: [waiting.id, recorded.id, unclear.id] });

  expect(await within(itemOf('Already in Atera')).findByText('In Atera')).toBeVisible();
  expect(within(itemOf('Already in Atera')).queryByRole('button', { name: /^More for/ })).not.toBeInTheDocument();
  expect(within(itemOf('No ticket')).queryByRole('button', { name: /^More for/ })).not.toBeInTheDocument();
  expect(within(itemOf('Came from Atera')).queryByRole('button', { name: /^More for/ })).not.toBeInTheDocument();

  await userEvent.click(await within(itemOf('Not in Atera yet')).findByRole('button', { name: /^More for 1\.5 h for Synthetic customer/ }));
  await userEvent.click(await screen.findByRole('menuitem', { name: 'Record in Atera' }));
  const dialog = await screen.findByRole('dialog', { name: 'Record on #4711 in Atera' });
  expect(within(dialog).getByText('Atera gets these hours only when you confirm; do not also add them in Atera by hand, or they are counted twice.')).toBeVisible();
  const preview = JSON.parse(fetch.mock.calls.find(([url]) => url === '/api/v1/actions/preview')![1]!.body as string);
  expect(preview).toEqual({ system: 'atera', kind: 'time.record', targetType: 'time-entry', targetId: waiting.id, parameters: {} });
});

it('opens the card of a recording without a clear answer from its row, to check it in Atera', async () => {
  vi.stubGlobal('fetch', server());
  renderRoutes([page(<TimesheetPage />)], '/', testUser(['time.own', 'service.read']));
  const unclearRow = itemOf(await screen.findByText('Unclear recording').then((node) => node.textContent!));
  expect(await within(unclearRow).findByText('Check needed')).toBeVisible();
  await userEvent.click(within(unclearRow).getByRole('button', { name: /^More for 0\.5 h for Synthetic customer/ }));
  expect(screen.queryByRole('menuitem', { name: 'Record in Atera' })).not.toBeInTheDocument();
  await userEvent.click(await screen.findByRole('menuitem', { name: 'Check the recording in Atera' }));
  const card = await screen.findByRole('dialog', { name: 'Record time in Atera · 0.5 h · #4713' });
  expect(within(card).getByRole('link', { name: 'Check in Atera' })).toHaveAttribute('href', 'https://atera.example/ticket/4713');
  expect(within(card).getByRole('radiogroup', { name: /Did it happen\?/ })).toBeVisible();
});

it('never offers to send while the read is pending or failed, then retries only the read', async () => {
  const fetch = server();
  const original = fetch.getMockImplementation()!;
  let release!: (result: Response) => void;
  const pending = new Promise<Response>(resolve => { release = resolve; });
  let lookups = 0;
  fetch.mockImplementation((url, init) => url === '/api/v1/actions/lookup' && ++lookups === 1 ? pending : original(url, init));
  vi.stubGlobal('fetch', fetch);
  renderRoutes([page(<TimesheetPage />)], '/', testUser(['time.own', 'service.read']));
  await screen.findByText('Not in Atera yet');
  const menu = () => within(itemOf('Not in Atera yet')).queryByRole('button', { name: /^More for/ });
  await waitFor(() => expect(lookups).toBe(1));
  expect(menu()).toBeNull();
  release(json({}, 503));
  expect(await screen.findByText(/Some Atera statuses are unavailable/)).toBeVisible();
  expect(menu()).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await waitFor(() => expect(menu()).toBeVisible());
  expect(lookups).toBe(2);
  expect(fetch.mock.calls.filter(([url]) => url.startsWith('/api/v1/time/entries?'))).toHaveLength(1);
  expect(fetch.mock.calls.some(([url]) => url === '/api/v1/actions' || url.endsWith('/preview'))).toBe(false);
});

it('does not offer a second recording when its result needs checking but the check id disappeared', async () => {
  const fetch = server();
  const original = fetch.getMockImplementation()!;
  fetch.mockImplementation(async (url, init) => url === '/api/v1/actions/lookup' ? json({ items: [
    { targetId: waiting.id, waiting: 1, done: 0, uncertain: 0, checkId: null },
    { targetId: unclear.id, waiting: 0, done: 0, uncertain: 1, checkId: null },
  ] }) : original(url, init));
  vi.stubGlobal('fetch', fetch);
  renderRoutes([page(<TimesheetPage />)], '/', testUser(['time.own']));
  expect(await screen.findByText('Atera pending')).toBeVisible();
  expect(within(itemOf('Unclear recording')).getByText('Check needed')).toBeVisible();
  for (const description of ['Not in Atera yet', 'Unclear recording']) {
    expect(within(itemOf(description)).queryByRole('button', { name: /^More for/ })).toBeNull();
  }
});

it('keeps the check open on a failed read and rejects a different target before showing the right card', async () => {
  const fetch = server();
  const original = fetch.getMockImplementation()!;
  let reads = 0;
  fetch.mockImplementation(async (url, init) => {
    if (url === '/api/v1/actions/' + uncertainAction.id) {
      if (++reads === 1) return json({}, 503);
      if (reads === 2) return json({ ...uncertainAction, targetId: waiting.id });
    }
    return original(url, init);
  });
  vi.stubGlobal('fetch', fetch);
  renderRoutes([page(<TimesheetPage />)], '/', testUser(['time.own', 'service.read']));
  await screen.findByText('Check needed');
  await userEvent.click(within(itemOf('Unclear recording')).getByRole('button', { name: /^More for/ }));
  await userEvent.click(await screen.findByRole('menuitem', { name: 'Check the recording in Atera' }));
  for (const count of [1, 2]) {
    const dialog = within(await screen.findByRole('dialog', { name: 'Record time in Atera' }));
    const retry = await dialog.findByRole('button', { name: 'Try again' });
    expect(reads).toBe(count);
    expect(dialog.queryByRole('radiogroup')).toBeNull();
    await userEvent.click(retry);
  }
  expect(await screen.findByRole('radiogroup', { name: /Did it happen/ })).toBeVisible();
  expect(reads).toBe(3);
});

it('shows independent PowerOffice history for own CRM entries without contacting the provider', async () => {
  const fetch = server();
  const original = fetch.getMockImplementation()!;
  const other = row('someone-else', { technicianId: 'u2', description: 'Another technician' });
  fetch.mockImplementation(async (url, init) => {
    if (url.startsWith('/api/v1/time/entries?')) {
      const result = await (await original(url, init)).json();
      return json({ ...result, items: [...result.items, other], totalCount: 6 });
    }
    if (url === '/api/v1/actions/kinds?system=poweroffice') return json([{ kind: 'time.record' }]);
    if (url === '/api/v1/actions/lookup' && JSON.parse(String(init?.body)).system === 'poweroffice') return json({ items: [
      { targetId: waiting.id, waiting: 0, done: 1, uncertain: 0, checkId: null },
      { targetId: recorded.id, waiting: 1, done: 0, uncertain: 0, checkId: null },
      { targetId: unclear.id, waiting: 0, done: 0, uncertain: 1, checkId: 'go-check' },
    ] });
    return original(url, init);
  });
  vi.stubGlobal('fetch', fetch);
  renderRoutes([page(<TimesheetPage />)], '/', testUser(['time.own', 'service.read']));
  expect(await screen.findByText('In PowerOffice')).toBeVisible();
  expect(within(itemOf('Already in Atera')).getByText('PowerOffice Go pending')).toBeVisible();
  const review = screen.getAllByRole('button', { name: /^PowerOffice ·/ });
  expect(review).toHaveLength(1);
  expect(itemOf('No ticket')).toContainElement(review[0]!);
  const calls = fetch.mock.calls.filter(([url]) => url === '/api/v1/actions/lookup').map(([, init]) => JSON.parse(String(init?.body)));
  expect(calls).toContainEqual({ system: 'poweroffice', targetType: 'time-entry', targetIds: [waiting.id, recorded.id, unclear.id, noTicket.id] });
  await userEvent.click(within(itemOf('Unclear recording')).getByRole('button', { name: /^More for/ }));
  expect(await screen.findByRole('menuitem', { name: 'Check the recording in PowerOffice' })).toBeVisible();
  expect(screen.getByRole('menuitem', { name: 'Check the recording in Atera' })).toBeVisible();
  expect(fetch.mock.calls.some(([url]) => url.includes('/time/poweroffice/'))).toBe(false);
});
