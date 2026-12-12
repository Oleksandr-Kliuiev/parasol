import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { holdSearch } from '../../../test/heldSearch';
import { page, renderRoutes, testUser } from '../../../test/renderWithProviders';
import { alertPage, alertRead, syntheticAlert } from '../../../test/alerts';
import { formatReadAt } from '../../../shared/utils/format';
import { AlertQueuePage } from './AlertQueuePage';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const all = ['customers.read', 'service.read', 'activities.read', 'activities.write'];
const critical = syntheticAlert({ id: 'a1', title: 'Disk almost full on SRV-01', organizationName: 'Fjord IT AS' });
const warning = syntheticAlert({ id: 'a2', severity: 'Warning', title: 'Backup is late', organizationId: 'o2', organizationName: 'Vik Regnskap AS',
  deviceName: null, createdAt: '2026-10-20T06:00:00Z' });
const task = { id: 't1', organizationId: 'o1', subject: 'Free disk space on SRV-01', status: 'Open', assignee: { id: 'u2', name: 'Ola Tekniker' },
  dueAt: '2026-10-22T14:00:00Z', isAvailable: true };

/** What the server answers unless a test says otherwise. */
function served(url: URL) {
  if (url.pathname === '/api/v1/service/alerts') return json(alertPage([critical, warning], 'next', 30));
  if (url.pathname === '/api/v1/activities/source-tasks/lookup') return json({ items: [{ alertId: 'a1', task }] });
  if (url.pathname === '/api/v1/service/alerts/a2') return json(warning);
  return json({}, 404);
}
function stub(answer: (url: URL, init?: RequestInit) => Response | undefined = () => undefined) {
  const fetch = vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(input, 'https://parasoll.invalid');
    return answer(url, init) ?? served(url);
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}
const render = (path = '/alerts', permissions = all) =>
  renderRoutes([page(<AlertQueuePage />, '/alerts')], path, testUser(permissions));
const narrow = () => vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(max-width: 600px)', media: query,
  addEventListener: () => {}, removeEventListener: () => {} }));

afterEach(() => vi.unstubAllGlobals());

describe('alert queue', () => {
  it('lists open alerts in the server order with honest totals, the source, the age and each task or Assign', async () => {
    const fetch = stub(); render();
    const table = await screen.findByRole('table', { name: 'Alerts' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows.map((row) => within(row).getAllByRole('cell')[1]!.textContent)).toEqual([
      expect.stringContaining('Disk almost full on SRV-01'), expect.stringContaining('Backup is late')]);
    expect(within(rows[0]!).getByText('Critical')).toBeVisible();
    expect(within(rows[0]!).getByText('Source: Atera')).toBeVisible();
    expect(within(rows[0]!).getAllByRole('cell')[1]).toHaveTextContent('SRV-01 · Source: Atera');
    expect(within(rows[0]!).getByRole('link', { name: 'Fjord IT AS' })).toHaveAttribute('href', '/organizations/o1?tab=drift');
    const age = rows[0]!.querySelector('time')!;
    expect(age).toHaveAttribute('dateTime', '2026-10-21T06:00:00Z');
    expect(age).toHaveAttribute('title');
    // The first alert has a task: who and when, as a way to it; the second is open without one.
    expect(within(rows[0]!).getByRole('link', { name: /Ola Tekniker · due .*: task Free disk space on SRV-01/ })).toBeVisible();
    expect(within(rows[1]!).getByRole('button', { name: 'Assign Backup is late' })).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent('30 alerts: 1 critical, 1 warnings');
    expect(screen.getByText('Showing 2 of 30')).toBeVisible();
    // How fresh the stored alerts are, from the same answer as the rows.
    expect(screen.getByText(`Atera read at ${formatReadAt('2026-10-21T06:30:00Z')}`)).toBeVisible();
    // Open alerts by default, a page of 25, and one task lookup for the page.
    const urls = fetch.mock.calls.map(([url]) => String(url));
    expect(urls).toContain('/api/v1/service/alerts?limit=25');
    const lookups = fetch.mock.calls.filter(([url]) => String(url).endsWith('/source-tasks/lookup'));
    expect(lookups).toHaveLength(1);
    expect(JSON.parse(String(lookups[0]![1]!.body))).toEqual({ alertIds: ['a1', 'a2'] });
  });

  it('narrows by state, severity and search, and offers to clear what hid every alert', async () => {
    const fetch = stub((url) => url.pathname === '/api/v1/service/alerts' && url.searchParams.get('q') === 'nothing'
      ? json(alertPage([])) : undefined);
    const { router } = render();
    await screen.findByRole('table', { name: 'Alerts' });
    await userEvent.click(screen.getByRole('button', { name: 'Resolved' }));
    await waitFor(() => expect(router.state.location.search).toBe('?state=resolved'));
    expect(screen.getByRole('columnheader', { name: 'Resolved' })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: /^Warning/ }));
    await waitFor(() => expect(router.state.location.search).toBe('?state=resolved&severity=warning'));
    await waitFor(() => expect(fetch.mock.calls.map(([url]) => String(url))).toContain('/api/v1/service/alerts?state=Resolved&severity=Warning&limit=25'));
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search title or device' }), 'nothing');
    expect(await screen.findByText('No alerts match these filters.')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(router.state.location.search).toBe('?state=resolved'));
    expect(screen.getByRole('searchbox', { name: 'Search title or device' })).toHaveValue('');
  });

  // The search is read after a pause in typing; a click on a row must not get lost while its answer is on the way (M42 e2e, Firefox).
  it('keeps the rows in place while a search is read, so a click on one still opens it, and claims no count for them', async () => {
    const { fetch, requested, answer } = holdSearch((url) => url.includes('q=Backup'), (url) => served(new URL(url, 'https://parasoll.invalid')));
    vi.stubGlobal('fetch', fetch);
    const { router } = render();
    const row = await screen.findByRole('button', { name: 'Backup is late' });
    expect(screen.getByRole('status')).toHaveTextContent('30 alerts: 1 critical, 1 warnings');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search title or device' }), { target: { value: 'Backup' } });
    await requested();

    // The same rows, not a loading placeholder, and the read line above them stays, so nothing moves under the pointer.
    expect(screen.getByRole('button', { name: 'Backup is late' })).toBe(row);
    expect(row.closest('[aria-busy]')).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByText(`Atera read at ${formatReadAt('2026-10-21T06:30:00Z')}`)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Refresh alerts' })).toBeEnabled();
    // They are not the answer to the new search: no count and no end of the list is said for them.
    expect(screen.getByRole('status')).toHaveTextContent('Loading…');
    expect(screen.queryByText('Showing 2 of 30')).not.toBeInTheDocument();

    await userEvent.click(row);
    expect(router.state.location.search).toBe('?alert=a2');
    expect(await screen.findByRole('dialog', { name: 'Backup is late' })).toBeVisible();
    await answer(alertPage([warning]));
    expect(await screen.findByText('1 alert: 0 critical, 1 warnings')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Disk almost full on SRV-01', hidden: true })).not.toBeInTheDocument();
  }, 15_000);

  it('keeps the headings of the rows on screen while another state is read, and does not repeat an empty answer', async () => {
    const { fetch, requested, answer } = holdSearch((url) => url.includes('state=Resolved'),
      (url) => url.includes('q=nothing') ? json(alertPage([])) : served(new URL(url, 'https://parasoll.invalid')));
    vi.stubGlobal('fetch', fetch);
    render();
    const row = await screen.findByRole('button', { name: 'Backup is late' });
    await userEvent.click(screen.getByRole('button', { name: 'Resolved' }));
    await requested();
    // Still the open alerts, raised when they were: the column says so until the resolved ones are there.
    expect(screen.getByRole('button', { name: 'Backup is late' })).toBe(row);
    expect(screen.getByRole('columnheader', { name: 'Raised' })).toBeVisible();
    await answer(alertPage([{ ...warning, state: 'Resolved', resolvedAt: '2026-10-21T07:00:00Z' }]));
    expect(await screen.findByRole('columnheader', { name: 'Resolved' })).toBeVisible();

    await userEvent.click(within(screen.getByRole('group', { name: 'Show' })).getByRole('button', { name: 'Open' }));
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search title or device' }), 'nothing');
    expect(await screen.findByText('No alerts match these filters.')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Resolved' }));
    await requested();
    expect(screen.queryByText('No alerts match these filters.')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Loading…')).toBeInTheDocument();
  }, 15_000);

  it('opens the alert named by the address in a side panel with its fields, its source and its task part', async () => {
    stub((url) => url.pathname === '/api/v1/service/alerts/a2'
      ? json({ ...warning, url: 'https://app.atera.com/new/alert/920030' }) : undefined);
    render('/alerts?alert=a2');
    const panel = await screen.findByRole('dialog', { name: 'Backup is late' });
    expect(within(panel).getByText('Warning')).toBeVisible();
    expect(within(panel).getByRole('link', { name: 'Vik Regnskap AS' })).toHaveAttribute('href', '/organizations/o2?tab=drift');
    expect(within(panel).getByRole('link', { name: 'Open in Atera' })).toHaveAttribute('href', 'https://app.atera.com/new/alert/920030');
    expect(within(panel).getByRole('link', { name: 'Open in Atera' })).toHaveAttribute('rel', 'noopener noreferrer');
    expect(within(panel).getByText('Open')).toBeVisible();
    expect(await within(panel).findByRole('button', { name: 'Assign' })).toBeVisible();
    // How fresh the stored copy is, apart from when the alert was raised.
    expect(await within(panel).findByText(`Atera read at ${formatReadAt('2026-10-21T06:30:00Z')}`)).toBeVisible();
  });

  it('says a read that did not finish, or a next read that is overdue, in the warning tone with the way to the connections page', async () => {
    let read = alertRead({ complete: false });
    stub((url) => url.pathname === '/api/v1/service/alerts' ? json(alertPage([critical, warning], null, 2, [read])) : undefined);
    render('/alerts', [...all, 'integrations.manage']);
    expect(await screen.findByText(`Atera: the read at ${formatReadAt('2026-10-21T06:30:00Z')} did not finish ·`)).toBeVisible();
    expect(screen.getByRole('link', { name: 'Connection status' })).toHaveAttribute('href', '/connections');

    read = alertRead({ late: true });
    await userEvent.click(screen.getByRole('button', { name: 'Refresh alerts' }));
    expect(await screen.findByText(`Atera read at ${formatReadAt('2026-10-21T06:30:00Z')}: the next read is late ·`)).toBeVisible();

    read = alertRead({ startedAt: null, complete: false });
    await userEvent.click(screen.getByRole('button', { name: 'Refresh alerts' }));
    expect(await screen.findByText('Atera not read yet')).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Connection status' })).not.toBeInTheDocument();
  });

  it('says an alert without a configured link has none', async () => {
    stub(); render('/alerts?alert=a2');
    const panel = await screen.findByRole('dialog', { name: 'Backup is late' });
    expect(within(panel).getByText('No link to alerts in Atera is set up.')).toBeVisible();
    expect(within(panel).queryByRole('link', { name: 'Open in Atera' })).not.toBeInTheDocument();
  });

  it('says an alert that is no longer stored is gone, without a retry that would find nothing', async () => {
    stub((url) => url.pathname === '/api/v1/service/alerts/gone' ? json({ code: 'SRV_ALERT_NOT_FOUND', status: 404 }, 404) : undefined);
    render('/alerts?alert=gone');
    const panel = await screen.findByRole('dialog', { name: 'Alert' });
    expect(await within(panel).findByText('This alert is not stored in Parasoll.')).toBeVisible();
    expect(within(panel).queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });

  it('shows cards on a phone, with the same facts and actions', async () => {
    narrow(); stub(); render();
    const list = await screen.findByRole('list', { name: 'Alerts' });
    const cards = within(list).getAllByRole('listitem');
    expect(cards).toHaveLength(2);
    expect(within(cards[0]!).getByText('Critical')).toBeVisible();
    expect(within(cards[0]!).getByRole('link', { name: 'Fjord IT AS' })).toBeVisible();
    expect(within(cards[1]!).getByRole('button', { name: 'Assign Backup is late' })).toBeVisible();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it.each([true, false])('restores the task link when the search returns before closing the assignment dialog: %s', async (beforeClose) => {
    let release: () => void = () => {};
    const searched = new Promise<void>((resolve) => { release = resolve; });
    const made = { ...task, id: 't2', subject: 'Check the backup' };
    let created = false;
    stub((url, init) => {
      if (url.pathname === '/api/v1/activities/source-tasks/preview') return json({ alert: warning, fingerprint: 'b'.repeat(64),
        subject: 'Backup is late', priority: 'Normal', task: null, canCreate: true });
      if (url.pathname === '/api/v1/identity/users') return json({ items: [], nextCursor: null, totalCount: 0 });
      if (url.pathname === '/api/v1/activities/source-tasks' && init?.method === 'POST') { created = true; return json({ status: 'CREATED', task: made }); }
      if (url.pathname === '/api/v1/activities/source-tasks/lookup') return json({ items: [{ alertId: 'a1', task }, ...(created ? [{ alertId: 'a2', task: made }] : [])] });
      return undefined;
    });
    const fetch = vi.mocked(globalThis.fetch);
    const answer = fetch.getMockImplementation()!;
    // The search's page waits, so the list is read again while the dialog is open.
    fetch.mockImplementation(async (input, init) => {
      if (new URL(String(input), 'https://parasoll.invalid').searchParams.get('q') === 'Backup') await searched;
      return answer(input as string, init);
    });
    render();
    await screen.findByRole('table', { name: 'Alerts' });
    // Type before opening the modal. The debounced read arrives while the dialog is open.
    const assign = screen.getByRole('button', { name: 'Assign Backup is late' });
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search title or device' }), { target: { value: 'Backup' } });
    await userEvent.click(assign);
    const dialog = await screen.findByRole('dialog', { name: 'Assign alert' });
    await waitFor(() => expect(within(dialog).getByRole('textbox', { name: 'Task subject' })).toHaveValue('Backup is late'));
    // The page behind the modal is hidden from the accessibility tree, so the list is looked up with hidden: true.
    // It keeps its rows, marked busy, until the search's answer is there.
    await waitFor(() => expect(screen.getByRole('table', { name: 'Alerts', hidden: true }).closest('[aria-busy]')).toHaveAttribute('aria-busy', 'true'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create task' }));
    expect(await within(dialog).findByText('Task created.')).toBeVisible();
    if (beforeClose) {
      release();
      await waitFor(() => expect(screen.getByRole('table', { name: 'Alerts', hidden: true })).toBeInTheDocument());
      expect(within(dialog).getByText('Task created.')).toBeVisible();
    }
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    if (!beforeClose) {
      await waitFor(() => expect(dialog).not.toBeInTheDocument());
      release();
    }
    const taskLink = await screen.findByRole('link', { name: /Ola Tekniker · due .*: task Check the backup/ });
    await waitFor(() => expect(taskLink).toHaveFocus());
    // A pointer or keyboard action during the dialog exit ends the pending focus return.
    const search = screen.getByRole('searchbox', { name: 'Search title or device' });
    if (beforeClose) await userEvent.click(search);
    else {
      fireEvent.keyDown(taskLink, { key: 'Tab' });
      search.focus();
    }
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    expect(search).toHaveFocus();
  });

  it('asks no task lookup without activity access and offers no Assign without write access', async () => {
    const fetch = stub(); render('/alerts', ['service.read']);
    const table = await screen.findByRole('table', { name: 'Alerts' });
    expect(within(table).queryByRole('button', { name: /^Assign/ })).not.toBeInTheDocument();
    expect(fetch.mock.calls.some(([url]) => String(url).includes('/source-tasks'))).toBe(false);
  });

  it('closes to No access for someone who cannot read service data', () => {
    const fetch = stub(); render('/alerts', ['customers.read']);
    expect(screen.getByRole('heading', { name: 'No access' })).toBeVisible();
    expect(fetch).not.toHaveBeenCalled();
  });
});

it('refreshes unchanged alert ids with their current assignments and starts again on page one', async () => {
  let assigned = false; let continuations = 0;
  const fetch = stub(url => {
    if (url.pathname.endsWith('/alerts')) {
      if (url.searchParams.has('cursor')) { continuations++; return json(alertPage([warning], null, 2)); }
      return json(alertPage([critical], 'next', 2));
    }
    if (url.pathname.endsWith('/lookup')) return json({ items: assigned ? [{ alertId: 'a1', task }] : [] });
  });
  render();
  await screen.findByRole('button', { name: /Assign Disk/ });
  await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
  await screen.findByText(warning.title);
  assigned = true;
  await userEvent.click(screen.getByRole('button', { name: 'Refresh alerts' }));
  expect(await screen.findByText(/Ola Tekniker/)).toBeVisible();
  expect(screen.queryByText(warning.title)).toBeNull();
  expect(continuations).toBe(1);
  expect(fetch.mock.calls.filter(([u]) => u.endsWith('/lookup'))).toHaveLength(3);
});
