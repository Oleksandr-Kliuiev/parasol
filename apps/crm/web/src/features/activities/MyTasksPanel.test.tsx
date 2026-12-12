import { useState } from 'react';
import { Toaster } from '@fluentui/react-components';
import { afterEach, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CurrentUserContext } from '../../auth/CurrentUserContext';
import { TOASTER_ID } from '../../app/toaster';
import { page, renderRoutes, testUser } from '../../test/renderWithProviders';
import { syntheticActivity } from '../../test/activities';
import { MyTasksPanel } from './MyTasksPanel';

const permissions = ['activities.read', 'activities.write'];
const first = syntheticActivity(); const second = syntheticActivity('task-two');
const response = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
const result = (items = [first], nextCursor: string | null = null, totalCount = items.length) => response({ items, nextCursor, totalCount });
const render = (allowed = permissions) => renderRoutes([page(<MyTasksPanel />)], '/', testUser(allowed));
const refresh = () => screen.getByRole('button', { name: 'Refresh my tasks' });
const failure = 'Your tasks could not be read. No previous tasks are shown. Refresh to try again.';
afterEach(() => vi.unstubAllGlobals());

it('does not request or show personal tasks without activities.read', () => {
  const fetch = vi.fn(); vi.stubGlobal('fetch', fetch); render(['activities.write']);
  expect(screen.queryByRole('region', { name: 'My tasks' })).not.toBeInTheDocument(); expect(fetch).not.toHaveBeenCalled();
});

it('shows an initial read error instead of no tasks, and recovers only on explicit keyboard refresh', async () => {
  let failed = true; const fetch = vi.fn(async () => failed ? response({ detail: 'synthetic-private-error' }, 503) : result());
  vi.stubGlobal('fetch', fetch); render(); expect(await screen.findByText(failure)).toBeVisible();
  expect(screen.queryByText('Nothing assigned to you right now.')).not.toBeInTheDocument();
  expect(screen.queryByText('synthetic-private-error')).not.toBeInTheDocument();
  fireEvent(document, new Event('visibilitychange')); fireEvent(window, new Event('online')); expect(fetch).toHaveBeenCalledTimes(1);
  failed = false; refresh().focus(); await userEvent.keyboard('{Enter}');
  expect(await screen.findByText(first.subject)).toBeVisible(); expect(refresh()).toHaveFocus(); expect(fetch).toHaveBeenCalledTimes(2);
});

it('clears the rows while a refresh waits, retains focus and refuses repeated activation', async () => {
  let finish!: (value: Response) => void; let reads = 0;
  const fetch = vi.fn(async () => ++reads === 1 ? result() : new Promise<Response>(resolve => { finish = resolve; }));
  vi.stubGlobal('fetch', fetch); render(); await screen.findByText(first.subject);
  refresh().focus(); await userEvent.keyboard('{Enter}');
  expect(refresh()).toHaveFocus(); expect(refresh()).toHaveAttribute('aria-disabled', 'true');
  expect(screen.queryByText(first.subject)).not.toBeInTheDocument();
  await userEvent.keyboard('{Enter} '); fireEvent.click(refresh()); expect(fetch).toHaveBeenCalledTimes(2);
  await act(async () => finish(result([second]))); expect(await screen.findByText(second.subject)).toBeVisible(); expect(refresh()).toHaveFocus();
});

it('removes old tasks after a failed refresh', async () => {
  let failed = false; vi.stubGlobal('fetch', vi.fn(async () => failed ? response({}, 403) : result()));
  render(); await screen.findByText(first.subject); failed = true; await userEvent.click(refresh());
  expect(await screen.findByText(failure)).toBeVisible(); expect(screen.queryByText(first.subject)).not.toBeInTheDocument();
  expect(screen.queryByText('Nothing assigned to you right now.')).not.toBeInTheDocument();
});

it('loads pages only on request, respects a terminal cursor and refreshes from page one', async () => {
  const fetch = vi.fn(async (url: string) => url.includes('cursor=') ? result([second], null, 2) : result([first], 'next-one', 2));
  vi.stubGlobal('fetch', fetch); render(); await screen.findByText('Showing 1 of 2'); expect(fetch).toHaveBeenCalledTimes(1);
  await userEvent.click(screen.getByRole('button', { name: 'Load more' })); expect(await screen.findByText('Showing 2 of 2')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  await userEvent.click(refresh()); await screen.findByText('Showing 1 of 2'); expect(screen.queryByText(second.subject)).not.toBeInTheDocument();
  expect(fetch.mock.calls.map(([url]) => url)).toEqual(['/api/v1/activities/?mine=true&open=true&limit=10',
    '/api/v1/activities/?mine=true&open=true&limit=10&cursor=next-one', '/api/v1/activities/?mine=true&open=true&limit=10']);
});

it('clears earlier pages after a next-page error and recovers from the first page', async () => {
  const fetch = vi.fn(async (url: string) => url.includes('cursor=') ? response({}, 500) : result([first], 'next-one', 2));
  vi.stubGlobal('fetch', fetch); render(); await screen.findByText(first.subject); await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
  expect(await screen.findByText(failure)).toBeVisible(); expect(screen.queryByText(first.subject)).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  await userEvent.click(refresh()); expect(await screen.findByText(first.subject)).toBeVisible();
  expect(fetch.mock.calls.at(-1)![0]).not.toContain('cursor='); expect(fetch).toHaveBeenCalledTimes(3);
});

it('shows a repeated task only once with its latest value and counts distinct rows', async () => {
  const updated = { ...first, subject: 'Updated due date task', dueAt: '2026-10-18T08:00:00Z' };
  const fetch = vi.fn(async (url: string) => url.includes('cursor=') ? result([updated, second], null, 3) : result([first], 'next-one', 3));
  vi.stubGlobal('fetch', fetch); render(); await screen.findByText(first.subject);
  await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
  expect(await screen.findByText('Showing 2 of 3')).toBeVisible();
  expect(screen.queryByText(first.subject)).not.toBeInTheDocument();
  expect(screen.getAllByText(updated.subject)).toHaveLength(1);
  expect(within(screen.getByRole('region', { name: 'My tasks' })).getAllByRole('listitem')).toHaveLength(2);
  expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('aborts a pending page on refresh and ignores its late reply', async () => {
  let finish!: (value: Response) => void; let signal!: AbortSignal;
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    if (url.includes('cursor=')) { signal = init.signal as AbortSignal; return new Promise<Response>(resolve => { finish = resolve; }); }
    return result([first], 'next-one', 2);
  });
  vi.stubGlobal('fetch', fetch); render(); await screen.findByText(first.subject); await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
  await userEvent.click(refresh()); await screen.findByText(first.subject); expect(signal.aborted).toBe(true);
  await act(async () => finish(result([second]))); expect(screen.queryByText(second.subject)).not.toBeInTheDocument(); expect(fetch).toHaveBeenCalledTimes(3);
});

it.each(['employee', 'permissions', 'revoked'])('aborts an old read and drops its late data after changing %s', async change => {
  let finish!: (value: Response) => void; let signal!: AbortSignal; let reads = 0;
  const fetch = vi.fn(async (_: string, init: RequestInit) => {
    if (++reads === 1) { signal = init.signal as AbortSignal; return new Promise<Response>(resolve => { finish = resolve; }); }
    return result([second]);
  });
  vi.stubGlobal('fetch', fetch);
  function Host() {
    const [user, setUser] = useState(testUser(permissions));
    return <CurrentUserContext.Provider value={user}><button onClick={() => setUser({ ...testUser(change === 'revoked' ? [] : ['activities.read']),
      id: change === 'employee' ? 'new-employee' : user.id })}>Change scope</button><MyTasksPanel /></CurrentUserContext.Provider>;
  }
  renderRoutes([page(<Host />)], '/', testUser(permissions)); await waitFor(() => expect(reads).toBe(1));
  await userEvent.click(screen.getByRole('button', { name: 'Change scope' })); expect(signal.aborted).toBe(true);
  if (change !== 'revoked') expect(await screen.findByText(second.subject)).toBeVisible();
  await act(async () => finish(result([first]))); expect(screen.queryByText(first.subject)).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /^Mark .* as done$/ })).not.toBeInTheDocument();
  expect(fetch).toHaveBeenCalledTimes(change === 'revoked' ? 1 : 2);
});

it('allows a read-only employee to read tasks without offering completion', async () => {
  const fetch = vi.fn(async () => result()); vi.stubGlobal('fetch', fetch); render(['activities.read']);
  await screen.findByText(first.subject);
  expect(screen.queryByRole('button', { name: /^Mark .* as done$/ })).not.toBeInTheDocument(); expect(fetch).toHaveBeenCalledTimes(1);
});

it('rechecks only page one after completion and discards prior continuations', async () => {
  let completed = false;
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    if (init.method === 'POST') { completed = true; return response(second); }
    return url.includes('cursor=') ? result([second], null, 2) : result([first], completed ? null : 'next-one', completed ? 1 : 2);
  });
  vi.stubGlobal('fetch', fetch); renderRoutes([page(<><Toaster toasterId={TOASTER_ID} /><MyTasksPanel /></>)], '/', testUser(permissions));
  await screen.findByText(first.subject); await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
  await screen.findByText(second.subject); await userEvent.click(screen.getByRole('button', { name: `Mark ${second.subject} as done` }));
  expect(await screen.findByText(`${second.subject} marked as done`)).toBeVisible();
  await waitFor(() => expect(screen.queryByText(second.subject)).not.toBeInTheDocument());
  expect(fetch.mock.calls.filter(([, init]) => init.method === 'GET').map(([url]) => url)).toEqual([
    '/api/v1/activities/?mine=true&open=true&limit=10', '/api/v1/activities/?mine=true&open=true&limit=10&cursor=next-one',
    '/api/v1/activities/?mine=true&open=true&limit=10']);
});

it('shows no tasks only after a successful empty read', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => result([]))); render();
  expect(await screen.findByText('Nothing assigned to you right now.')).toBeVisible(); expect(screen.queryByText(failure)).not.toBeInTheDocument();
});

it('links the chosen task to its exact customer activity and keeps the customer overview link', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => result())); render();
  const task = await screen.findByRole('link', { name: new RegExp(first.subject) });
  expect(task).toHaveTextContent(`Open activity for ${first.organizationName}`);
  expect(task).toHaveAttribute('href', '/organizations/customer-one?tab=activities&activityId=task-one');
  expect(screen.getByRole('link', { name: first.organizationName! })).toHaveAttribute('href', '/organizations/customer-one');
  expect(screen.getByText(/logged/)).toBeVisible();
});

it.each([['success', 'employee'], ['failure', 'permissions']])('does not publish late completion %s after changing %s', async (outcome, scope) => {
  let finish!: (value: Response) => void; let writes = 0; let changed = false;
  const fetch = vi.fn(async (_: string, init: RequestInit) => {
    if (init.method === 'POST') { ++writes; return new Promise<Response>(resolve => { finish = resolve; }); }
    return result([changed ? second : first]);
  });
  vi.stubGlobal('fetch', fetch);
  function Host() {
    const [user, setUser] = useState(testUser(permissions));
    return <CurrentUserContext.Provider value={user}><Toaster toasterId={TOASTER_ID} />
      <button onClick={() => { changed = true; setUser({ ...testUser(scope === 'permissions' ? ['activities.read'] : permissions),
        id: scope === 'employee' ? 'new-employee' : user.id }); }}>Change scope</button><MyTasksPanel /></CurrentUserContext.Provider>;
  }
  renderRoutes([page(<Host />)], '/', testUser(permissions)); await screen.findByText(first.subject);
  await userEvent.click(screen.getByRole('button', { name: `Mark ${first.subject} as done` }));
  await waitFor(() => expect(writes).toBe(1)); await userEvent.click(screen.getByRole('button', { name: 'Change scope' }));
  await screen.findByText(second.subject);
  await act(async () => finish(outcome === 'success' ? response(first) : response({ detail: 'synthetic-prior-scope-error' }, 500)));
  expect(screen.queryByText(`${first.subject} marked as done`)).not.toBeInTheDocument();
  expect(screen.queryByText('Something went wrong')).not.toBeInTheDocument();
  expect(screen.queryByText('synthetic-prior-scope-error')).not.toBeInTheDocument();
  expect(screen.getByText(second.subject)).toBeVisible(); expect(writes).toBe(1);
});

it('says the list may have changed on return to the tab, keeps the rows shown and refreshes only on request', async () => {
  let total = 1;
  const fetch = vi.fn(async (url: string) => (url.includes('limit=1&') || url.endsWith('limit=1') ? result([first], null, total) : result([first], null, 1)));
  vi.stubGlobal('fetch', fetch); render(); expect(await screen.findByText(first.subject)).toBeVisible();
  // Right after a read a return to the tab checks nothing.
  fireEvent(document, new Event('visibilitychange')); expect(fetch).toHaveBeenCalledTimes(1);
  const now = Date.now(); const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 31_000);
  total = 2; fireEvent(document, new Event('visibilitychange'));
  expect(await screen.findByText(/Your task list may have changed since it was read/)).toBeVisible();
  expect(fetch).toHaveBeenCalledTimes(2); expect(fetch.mock.calls[1]![0]).toContain('limit=1');
  // The rows are the last read; nothing was replaced.
  expect(screen.getByText(first.subject)).toBeVisible();
  clock.mockRestore();
  await userEvent.click(screen.getByRole('button', { name: 'Refresh now' }));
  await waitFor(() => expect(screen.queryByText(/Your task list may have changed/)).not.toBeInTheDocument());
  expect(fetch).toHaveBeenCalledTimes(3);
});

it('does not check a list that failed to read, which only the person recovers', async () => {
  const fetch = vi.fn(async () => response({ detail: 'synthetic-private-error' }, 503));
  vi.stubGlobal('fetch', fetch); render(); expect(await screen.findByText(failure)).toBeVisible();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 60_000);
  fireEvent(document, new Event('visibilitychange')); expect(fetch).toHaveBeenCalledTimes(1);
  clock.mockRestore();
});

it('opens a task in a side panel with its own address, with what the row leaves out, and Back closes it', async () => {
  const described = syntheticActivity('33af64f5-16f9-4ec2-9517-fd137f100010', { body: 'Synthetic note: replace the UPS battery', hasTechnicalSource: false,
    contactName: 'Synthetic contact', priority: 'High', createdBy: { id: 'u9', name: 'Synthetic lead' } });
  vi.stubGlobal('fetch', vi.fn(async () => result([described])));
  const { router } = renderRoutes([page(<MyTasksPanel />)], '/', testUser(permissions));
  await userEvent.click(await screen.findByRole('button', { name: `Details of ${described.subject}` }));
  const panel = await screen.findByRole('dialog', { name: described.subject });
  expect(router.state.location.search).toBe(`?task=${described.id}`);
  expect(within(panel).getByText('Synthetic note: replace the UPS battery')).toBeVisible();
  expect(within(panel).getByText('Synthetic contact')).toBeVisible();
  expect(within(panel).getByText('High')).toBeVisible();
  expect(within(panel).getByRole('link', { name: "Open in the customer's activities" })).toHaveAttribute('href', `/organizations/customer-one?tab=activities&activityId=${described.id}`);
  expect(within(panel).getByRole('button', { name: `Mark as done: ${described.subject}` })).toBeVisible();
  await act(async () => { await router.navigate(-1); });
  await waitFor(() => expect(screen.queryByRole('dialog', { name: described.subject })).not.toBeInTheDocument());
  expect(router.state.location.search).toBe('');
});

it('rejects an invalid task address without requesting an unrelated task', async () => {
  const fetch = vi.fn(async () => result([first])); vi.stubGlobal('fetch', fetch);
  renderRoutes([page(<MyTasksPanel />)], '/?task=missing-task', testUser(permissions));
  const panel = await screen.findByRole('dialog', { name: 'Invalid task link' });
  expect(within(panel).getByText(/check the link/)).toBeVisible();
  expect(fetch).toHaveBeenCalledTimes(1);
});

const searchBox = () => screen.getByRole('searchbox', { name: 'Search by task or customer' });
const linked = syntheticActivity('09c04c87-4e40-4f06-a198-a9ef4b5810db', { body: 'Synthetic work instructions' });

it('pages within a search, keeps the full tile count and restores the unfiltered queue with Escape', async () => {
  const summary = vi.fn();
  const fetch = vi.fn(async (url: string) => {
    if (!url.includes('search=')) return result([first], 'all', 23);
    return url.includes('cursor=') ? result([linked], null, 2) : result([second], 'next', 2);
  });
  vi.stubGlobal('fetch', fetch);
  const { router } = renderRoutes([page(<MyTasksPanel onSummary={summary} />)], '/', testUser(permissions));
  await screen.findByText('Showing 1 of 23');
  await userEvent.type(searchBox(), '  A&B fjord ');
  expect(screen.queryByText(first.subject)).not.toBeInTheDocument();
  await screen.findByText('Showing 1 of 2');
  await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
  expect(await screen.findByText('Showing 2 of 2')).toBeVisible();
  expect(fetch.mock.calls.at(-1)![0]).toBe('/api/v1/activities/?mine=true&open=true&limit=10&cursor=next&search=A%26B+fjord');
  expect(summary).toHaveBeenLastCalledWith(expect.objectContaining({ total: 23, failed: false }));
  expect(router.state.location.search).toBe('');
  searchBox().focus(); await userEvent.keyboard('{Escape}');
  expect(searchBox()).toHaveFocus(); expect(searchBox()).toHaveValue('');
  expect(screen.getByText('Showing 1 of 23')).toBeVisible();
  expect(screen.queryByText(linked.subject)).not.toBeInTheDocument();
});

it('updates both the search and the overall total on explicit refresh', async () => {
  let total = 20; const summary = vi.fn();
  vi.stubGlobal('fetch', vi.fn(async (url: string) => url.includes('search=')
    ? result(total === 20 ? [] : [second]) : result([first], 'next', total)));
  renderRoutes([page(<MyTasksPanel onSummary={summary} />)], '/', testUser(permissions));
  await screen.findByText('Showing 1 of 20');
  fireEvent.change(searchBox(), { target: { value: 'assigned' } });
  await screen.findByText(/No open tasks match/);
  total = 21; await userEvent.click(refresh());
  await screen.findByText(second.subject);
  await waitFor(() => expect(summary).toHaveBeenLastCalledWith(expect.objectContaining({ total: 21 })));
  expect(searchBox()).toHaveValue('assigned');
  await userEvent.click(screen.getByRole('button', { name: 'Clear task search' }));
  expect(await screen.findByText('Showing 1 of 21')).toBeVisible();
});

it('aborts old searches and distinguishes invalid input, no matches and a failed search', async () => {
  let finish!: (value: Response) => void; let signal!: AbortSignal;
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    if (url.includes('search=old')) { signal = init.signal as AbortSignal; return new Promise<Response>(resolve => { finish = resolve; }); }
    if (url.includes('search=fail')) return response({}, 503);
    return url.includes('search=') ? result([]) : result();
  });
  vi.stubGlobal('fetch', fetch); render(); await screen.findByText(first.subject);
  const change = (value: string) => fireEvent.change(searchBox(), { target: { value } });
  change('a b c d e f'); expect(searchBox()).toHaveAttribute('aria-invalid', 'true'); expect(fetch).toHaveBeenCalledTimes(1);
  change('old'); await waitFor(() => expect(signal).toBeDefined());
  change('new'); await waitFor(() => expect(signal.aborted).toBe(true));
  await screen.findByText(/No open tasks match/);
  await act(async () => finish(result([second])));
  expect(screen.queryByText(second.subject)).not.toBeInTheDocument();
  expect(screen.queryByText('Nothing assigned to you right now.')).not.toBeInTheDocument();
  change('fail'); expect(await screen.findByText(failure)).toBeVisible();
  expect(screen.queryByText(/No open tasks match/)).not.toBeInTheDocument();
});

it('retries the exact link after a read failure without walking the queue or exposing stale actions', async () => {
  let failed = true;
  const fetch = vi.fn(async (url: string) => url.includes('/personal/')
    ? failed ? response({ detail: 'synthetic-private' }, 503) : response(linked) : result([first], 'unread', 50));
  vi.stubGlobal('fetch', fetch);
  renderRoutes([page(<MyTasksPanel />)], '/?task=' + linked.id.toUpperCase(), testUser(permissions));
  const error = await screen.findByRole('dialog', { name: 'Could not load the task' });
  expect(within(error).queryByText('synthetic-private')).not.toBeInTheDocument();
  expect(within(error).queryByRole('link')).not.toBeInTheDocument();
  failed = false; await userEvent.click(within(error).getByRole('button', { name: 'Try again' }));
  const panel = await screen.findByRole('dialog', { name: linked.subject });
  expect(within(panel).getByText(linked.body!)).toBeVisible();
  expect(fetch.mock.calls.map(([url]) => url)).toEqual(['/api/v1/activities/?mine=true&open=true&limit=10',
    ...Array<string>(2).fill('/api/v1/activities/personal/' + linked.id)]);
});

it.each(['missing', 'other', 'closed', 'wrong-id'])('withholds the linked task and its controls when %s', async reason => {
  const fetch = vi.fn(async (url: string) => {
    if (!url.includes('/personal/')) return result([first], 'next', 20);
    if (reason === 'missing') return response({}, 404);
    return response({ ...linked, ...({ other: { assignee: { id: 'another' } }, closed: { status: 'Done' }, 'wrong-id': { id: 'another' } }[reason]) });
  });
  vi.stubGlobal('fetch', fetch); renderRoutes([page(<MyTasksPanel />)], '/?task=' + linked.id, testUser(permissions));
  const panel = await screen.findByRole('dialog', { name: 'Task not in your open list' });
  expect(within(panel).getByText(/completed, reassigned or removed/)).toBeVisible();
  expect(within(panel).queryByText(linked.body!)).not.toBeInTheDocument();
  expect(within(panel).queryByRole('link')).not.toBeInTheDocument();
  expect(fetch).toHaveBeenCalledTimes(2);
});
