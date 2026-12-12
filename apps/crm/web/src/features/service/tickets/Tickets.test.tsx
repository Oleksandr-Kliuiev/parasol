import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { page, renderRoutes, testUser } from '../../../test/renderWithProviders';
import type { ServiceSourceRead, Ticket, TicketComment, TicketDetail } from '../types';
import { TicketsPage } from './TicketsPage';

afterEach(() => vi.unstubAllGlobals());

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const read = (source: ServiceSourceRead['source'], startedAt: string | null = '2026-10-21T10:00:00Z'): ServiceSourceRead =>
  ({ source, system: 'atera', startedAt, complete: startedAt !== null, late: false });

const ticket = (id: string, changes: Partial<Ticket> = {}): Ticket => ({
  id, externalId: 4711, organizationId: 'o1', organizationName: 'Havbris AS', contactId: null, contactName: 'Kari Kunde', title: 'Printer is down',
  status: 'Open', isOpen: true, priority: 'High', type: 'Incident', technicianName: 'Tor Tekniker', createdAt: '2026-10-21T08:00:00Z', resolvedAt: null,
  lastActivityAt: '2026-10-21T09:00:00Z', url: 'https://atera.example/ticket/4711', ...changes,
});

const detail = (changes: Partial<TicketDetail> = {}): TicketDetail => ({
  ...ticket('t1'), system: 'atera', endUserEmail: 'kari@example.no', impact: null, source: 'Email', technicianUserId: null, firstResponseAt: null,
  commentsReadAt: '2026-10-21T10:01:00Z', ticketsRead: read('tickets'), conversationsRead: read('conversations'), ...changes,
});

const comment = (id: string, text: string, changes: Partial<TicketComment> = {}): TicketComment => ({
  id, externalId: id, text, isInternal: false, author: 'EndUser', authorName: 'Kari Kunde', technicianUserId: null, createdAt: '2026-10-21T08:00:00Z', ...changes,
});

const emptyLog = { items: [], nextCursor: null, totalCount: 0, uncertain: 0, waiting: 0 };

function api(overrides: (url: string, init?: RequestInit) => Response | null = () => null) {
  return vi.fn(async (url: string, init?: RequestInit) => {
    const custom = overrides(url, init);
    if (custom) return custom;
    if (url === '/api/v1/service/reads') return json([read('tickets'), read('conversations'), read('alerts'), read('devices')]);
    if (url.startsWith('/api/v1/service/tickets?')) return json({ items: [ticket('t1'), ticket('t2', { externalId: 4712, title: 'Outlook crashes', isOpen: true, priority: null })], nextCursor: null, totalCount: 2 });
    if (url === '/api/v1/service/tickets/t1') return json(detail());
    if (url.startsWith('/api/v1/service/tickets/t1/comments')) {
      // Newest first from the server.
      return url.includes('cursor=c1')
        ? json({ items: [comment('c1', 'The first message')], nextCursor: null, totalCount: 3 })
        : json({ items: [comment('c3', 'Internal: check the driver', { isInternal: true, author: 'Technician', authorName: 'Tor Tekniker' }),
          comment('c2', 'We are looking at it', { author: 'Technician', authorName: 'Tor Tekniker' })], nextCursor: 'c1', totalCount: 3 });
    }
    if (url.startsWith('/api/v1/actions?')) return json(emptyLog);
    return json({}, 404);
  });
}

const render = (path = '/tickets', permissions = ['service.read', 'service.write']) =>
  renderRoutes([page(<TicketsPage />, 'tickets')], path, testUser(permissions));

describe('tickets (M39.2)', () => {
  it('lists the tickets of every customer with their read time, and filters to open and mine in the address', async () => {
    const fetch = api(); vi.stubGlobal('fetch', fetch);
    const { router } = render();
    expect(await screen.findByRole('button', { name: '#4711 Printer is down' })).toBeVisible();
    expect(screen.getByText('2 open tickets')).toBeVisible();
    expect(screen.getByText(/^Open tickets \(Atera\) read at .* · Ticket messages \(Atera\) read at /)).toBeVisible();
    expect(fetch.mock.calls.map(([url]) => url)).toContain('/api/v1/service/tickets?openOnly=true&limit=25');

    await userEvent.click(screen.getByRole('button', { name: 'Mine' }));
    await waitFor(() => expect(router.state.location.search).toBe('?mine=1'));
    await waitFor(() => expect(fetch.mock.calls.map(([url]) => url)).toContain('/api/v1/service/tickets?openOnly=true&mine=true&limit=25'));
    await userEvent.click(screen.getByRole('button', { name: 'Open + last 90 days' }));
    await waitFor(() => expect(fetch.mock.calls.map(([url]) => url)).toContain('/api/v1/service/tickets?mine=true&limit=25'));
  });

  it('opens a ticket in its own panel with its facts, both read times and the conversation oldest first', async () => {
    vi.stubGlobal('fetch', api());
    const { router } = render();
    await userEvent.click(await screen.findByRole('button', { name: '#4711 Printer is down' }));
    expect(router.state.location.search).toBe('?ticket=t1');
    const panel = await screen.findByRole('dialog', { name: '#4711 Printer is down' });
    expect(within(panel).getByText('Havbris AS')).toBeVisible();
    expect(within(panel).getByText('Kari Kunde · kari@example.no')).toBeVisible();
    // The panel says how fresh the ticket list is; the conversation says when this ticket's messages were read.
    expect(within(panel).getByText(/^Open tickets \(Atera\) read at [^·]*$/)).toBeVisible();
    expect(within(panel).getByRole('link', { name: /Open in Atera/ })).toHaveAttribute('href', 'https://atera.example/ticket/4711');

    const conversation = within(within(panel).getByRole('region', { name: 'Conversation' }));
    await waitFor(() => expect(conversation.getAllByRole('listitem').map((item) => item.querySelector('p')?.textContent))
      .toEqual(['We are looking at it', 'Internal: check the driver']));
    expect(within(conversation.getAllByRole('listitem')[1]!).getByText('Internal note')).toBeVisible();
    await userEvent.click(conversation.getByRole('button', { name: 'Show earlier messages (2 of 3)' }));
    await waitFor(() => expect(conversation.getAllByRole('listitem').map((item) => item.querySelector('p')?.textContent))
      .toEqual(['The first message', 'We are looking at it', 'Internal: check the driver']));
  });

  it('sends a reply through the action confirmation and empties the box once the command is saved', async () => {
    let saved = false;
    const fetch = api((url, init) => {
      if (url === '/api/v1/actions/preview') return json({
        previewToken: 'token', expiresAt: null, system: 'atera', kind: 'ticket.reply', level: 'Standard',
        target: { type: 'ticket', id: '4711', name: '#4711 Printer is down', organizationId: 'o1', organizationName: 'Havbris AS', externalCustomerId: '17', url: null },
        effects: [{ code: 'VND_EFFECT_TICKET_REPLY', values: { to: 'Kari Kunde' } }, { code: 'VND_EFFECT_TICKET_AUTHOR', values: { name: 'Tor Tekniker' } }],
        block: null, confirmation: { reason: false, typedName: false, freshSignIn: false, holdSeconds: 0 }, simulated: false, paused: false,
      });
      if (url === '/api/v1/actions' && init?.method === 'POST') {
        saved = true;
        return json({ id: 'a1', system: 'atera', kind: 'ticket.reply', level: 'Standard', targetType: 'ticket', targetId: '4711', targetName: '#4711 Printer is down',
          organizationId: 'o1', organizationName: 'Havbris AS', parameters: { text: 'On my way' }, reason: null, status: 'Succeeded', outcomeCode: 'VND_SENT',
          outcome: 'Sent', reference: '900', attempts: 1, requestedBy: 'u1', requestedByName: 'Kari Nordmann', requestedAt: '2026-10-21T10:00:00Z',
          notBefore: '2026-10-21T10:00:00Z', startedAt: null, completedAt: null, closedBy: null, closedByName: null, closedAt: null, closeReason: null, etag: '"1"' }, 202);
      }
      return null;
    });
    vi.stubGlobal('fetch', fetch);
    render('/tickets?ticket=t1');
    const panel = await screen.findByRole('dialog', { name: '#4711 Printer is down' });
    const box = within(panel).getByRole('textbox', { name: 'Reply' });
    fireEvent.change(box, { target: { value: '  On my way  ' } });
    await userEvent.click(within(panel).getByRole('button', { name: 'Send the reply' }));

    const confirm = await screen.findByRole('dialog', { name: 'Reply in #4711' });
    expect(await within(confirm).findByText('Kari Kunde sees this reply in Atera, and gets it by e-mail when Atera\'s notifications are on.')).toBeVisible();
    expect(within(confirm).getByText('Atera shows it as written by Tor Tekniker.')).toBeVisible();
    expect(within(confirm).getByText('On my way')).toBeVisible();
    await userEvent.click(within(confirm).getByRole('button', { name: 'Send the reply' }));
    expect(await within(confirm).findByText('The vendor accepted the change.')).toBeVisible();
    expect(saved).toBe(true);
    const command = JSON.parse(fetch.mock.calls.find(([url, init]) => url === '/api/v1/actions' && init?.method === 'POST')![1]!.body as string);
    expect(command).toMatchObject({ system: 'atera', kind: 'ticket.reply', targetType: 'ticket', targetId: '4711', parameters: { text: 'On my way' } });
    expect(box).toHaveValue('');
  });

  it('names the author of a message once, also when the desk gave no name', async () => {
    vi.stubGlobal('fetch', api((url) => url.startsWith('/api/v1/service/tickets/t1/comments')
      ? json({ items: [comment('c5', 'From the portal', { authorName: null, author: 'Unknown' }), comment('c4', 'Still broken', { authorName: null })], nextCursor: null, totalCount: 2 })
      : null));
    render('/tickets?ticket=t1');
    const panel = await screen.findByRole('dialog', { name: '#4711 Printer is down' });
    const items = await within(within(panel).getByRole('region', { name: 'Conversation' })).findAllByRole('listitem');
    expect(items.map((item) => item.firstElementChild?.textContent?.replace(/just now|\d+ \w+ ago|now/g, '').trim())).toEqual(['Customer', 'Message']);
  });

  it('offers no changes to someone who only reads service data', async () => {
    vi.stubGlobal('fetch', api());
    render('/tickets?ticket=t1', ['service.read']);
    const panel = await screen.findByRole('dialog', { name: '#4711 Printer is down' });
    expect(within(panel).queryByRole('group', { name: 'Change the ticket' })).not.toBeInTheDocument();
    expect(within(panel).queryByRole('textbox', { name: 'Reply' })).not.toBeInTheDocument();
    expect(within(panel).getByRole('region', { name: 'Conversation' })).toBeVisible();
  });

  it('says No access without reading anything to someone without service data', async () => {
    const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
    render('/tickets', ['customers.read']);
    expect(await screen.findByRole('heading', { name: 'No access' })).toBeVisible();
    expect(fetch).not.toHaveBeenCalled();
  });
});

it('isolates audiences and protects a private draft on Back, Close and customer navigation', async () => {
  const fetch = api(); vi.stubGlobal('fetch', fetch);
  render(); await userEvent.click(await screen.findByText('#4711 Printer is down'));
  const panel = within(await screen.findByRole('dialog', { name: '#4711 Printer is down' }));
  await userEvent.click(panel.getByRole('radio', { name: 'Internal note' }));
  fireEvent.change(panel.getByRole('textbox', { name: 'Note' }), { target: { value: 'Staff only' } });
  await userEvent.click(panel.getByRole('radio', { name: 'Reply to the customer' }));
  expect(panel.getByRole('textbox', { name: 'Reply' })).toHaveValue('');
  expect(panel.getByRole('button', { name: 'Send the reply' })).toHaveAttribute('aria-disabled', 'true');
  fireEvent.change(panel.getByRole('textbox', { name: 'Reply' }), { target: { value: 'Customer text' } });
  await userEvent.click(panel.getByRole('button', { name: 'Close' }));
  await screen.findByText('Leave without saving?');
  await userEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
  await waitFor(() => expect(panel.getByRole('button', { name: 'Close' })).toHaveFocus());
  expect(panel.getByRole('textbox', { name: 'Reply' })).toHaveValue('Customer text');
  await userEvent.click(panel.getByRole('radio', { name: 'Internal note' }));
  expect(panel.getByRole('textbox', { name: 'Note' })).toHaveValue('Staff only');
  const customer = panel.getByRole('link', { name: 'Havbris AS' });
  await userEvent.click(customer);
  await userEvent.click(await screen.findByRole('button', { name: 'Keep editing' }));
  await waitFor(() => expect(customer).toHaveFocus());
  expect(await panel.findByRole('textbox', { name: 'Note' })).toHaveValue('Staff only');
  expect(fetch.mock.calls.filter(([u]) => u.endsWith('/actions'))).toHaveLength(0);
});

it('a second read returning 404 removes both the cached contact and the command controls', async () => {
  let n = 0;
  vi.stubGlobal('fetch', api(u => u.endsWith('/tickets/t1') && ++n === 2 ? json({}, 404) : null));
  render();
  await userEvent.click(await screen.findByText('#4711 Printer is down'));
  const old = within(await screen.findByRole('dialog', { name: '#4711 Printer is down' }));
  await userEvent.click(old.getByRole('button', { name: 'Close' }));
  await userEvent.click(await screen.findByRole('button', { name: '#4711 Printer is down' }));
  await screen.findByText('Parasoll has no saved copy of this ticket.');
  const current = within(screen.getByRole('dialog'));
  expect(current.queryByText(/Kari Kunde/)).toBeNull();
  expect(current.queryByRole('button', { name: 'Close ticket' })).toBeNull();
  expect(current.queryByRole('textbox', { name: 'Reply' })).toBeNull();
});

it('keeps already loaded rows and retries only the failed continuation', async () => {
  let pages = 0;
  vi.stubGlobal('fetch', api(u => u.startsWith('/api/v1/service/tickets?') ? u.includes('cursor=')
    ? ++pages === 1 ? json({}, 503) : json({ items: [ticket('t2', { externalId: 4712 })], totalCount: 2, nextCursor: null })
    : json({ items: [ticket('t1')], totalCount: 2, nextCursor: 'next' }) : null));
  render();
  await userEvent.click(await screen.findByRole('button', { name: 'Load more' }));
  await screen.findByText(/Could not load the next page/);
  expect(screen.getByText('#4711 Printer is down')).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('#4712 Printer is down')).toBeVisible();
  expect(screen.getByText('#4711 Printer is down')).toBeVisible();
});

it('a lost reply is found by its original command key after the panel is remounted, with no second send', async () => {
  const stored = { id: 'a1', system: 'atera', kind: 'ticket.reply', targetType: 'ticket', targetId: '4711', status: 'Succeeded',
    parameters: { text: 'Synthetic reply' }, requestedBy: 'u1' };
  let key = ''; let sends = 0;
  const fetch = api((url, init) => {
    if (url.endsWith('/actions/preview')) return json({
      previewToken: 'token', system: 'atera', kind: 'ticket.reply', level: 'Standard',
      target: { type: 'ticket', id: '4711', name: '#4711 Printer is down', organizationName: 'Havbris AS' },
      effects: [], block: null, confirmation: { reason: false, typedName: false, freshSignIn: false, holdSeconds: 0 },
    });
    if (url === '/api/v1/actions') {
      sends++; key = JSON.parse(String(init?.body)).commandKey;
      throw new TypeError('Lost response');
    }
    if (url === '/api/v1/actions/by-command/' + key) return json(stored);
    return null;
  });
  vi.stubGlobal('fetch', fetch);
  const first = render('/tickets?ticket=t1');
  const panel = within(await screen.findByRole('dialog', { name: '#4711 Printer is down' }));
  fireEvent.change(panel.getByRole('textbox', { name: 'Reply' }), { target: { value: 'Synthetic reply' } });
  await userEvent.click(panel.getByRole('button', { name: 'Send the reply' }));
  const ask = within(await screen.findByRole('dialog', { name: 'Reply in #4711' }));
  await waitFor(() => expect(ask.getByRole('button', { name: 'Send the reply' })).toBeEnabled());
  await userEvent.click(ask.getByRole('button', { name: 'Send the reply' }));
  await ask.findByText(/Could not reach the server/);
  expect(key).toMatch(/^[a-f0-9-]{36}$/);
  expect(JSON.stringify(sessionStorage)).not.toContain('Synthetic reply');
  first.unmount();
  render('/tickets?ticket=t1');
  const back = within(await screen.findByRole('dialog', { name: '#4711 Printer is down' }));
  await userEvent.click(back.getByRole('button', { name: 'Check the action log' }));
  await back.findByText(/The log already contains/);
  await userEvent.click(back.getByRole('button', { name: /Reviewed/ }));
  expect(back.queryByText(/The log already contains/)).toBeNull();
  expect(sends).toBe(1);
  expect(JSON.stringify(sessionStorage)).not.toContain(key);
});

it('opens time directly with the verified customer and ticket, without inventing a source task', async () => {
  const fetch = api((u, init) => {
    if (u.startsWith('/api/v1/service/work-tickets?organizationId=o1&search=4711')) return json({
      items: [ticket('t1')], nextCursor: null, totalCount: 1,
    });
    if (u.includes('work-types') || u.includes('actions/kinds')) return json([]);
    if (u.includes('/projects')) return json(emptyLog);
    if (u.endsWith('/time/entries') && init?.method === 'POST') return json({ id: 'time-id' }, 201);
    return null;
  });
  vi.stubGlobal('fetch', fetch); render('/tickets?ticket=t1', ['service.read', 'time.own']);
  await userEvent.click(await screen.findByRole('button', { name: 'Register hours' }));
  const form = within(await screen.findByRole('dialog', { name: 'Register hours' }));
  expect(form.getByRole('textbox', { name: 'Ticket' })).toHaveValue('#4711 · Printer is down');
  fireEvent.change(form.getByRole('textbox', { name: 'Hours' }), { target: { value: '45 min' } });
  fireEvent.change(form.getByRole('textbox', { name: 'Description' }), { target: { value: 'Work' } });
  await userEvent.click(form.getByRole('button', { name: 'Register hours' }));
  const req = fetch.mock.calls.find(([url]) => url.endsWith('/time/entries'));
  expect(JSON.parse(String(req?.[1]?.body))).toMatchObject({ organizationId: 'o1', ticketId: 't1', externalTicketId: 4711,
    sourceActivityId: null, hours: 0.75 });
});

it('keeps the query, mine filter, open ticket and focus when returning from the customer', async () => {
  const fetch = api(u => u.startsWith('/api/v1/customers/organizations?') ? json(emptyLog) : null);
  vi.stubGlobal('fetch', fetch);
  const { router } = renderRoutes([page(<TicketsPage />, 'tickets'), page(<p>Customer view</p>, 'organizations/:id')],
    '/tickets?mine=1', testUser(['service.read', 'customers.read']));
  const search = screen.getByRole('searchbox', { name: 'Search title or number' });
  await screen.findByRole('button', { name: '#4711 Printer is down' });
  await userEvent.type(search, 'Printer');
  expect(screen.queryByRole('button', { name: '#4711 Printer is down' })).not.toBeInTheDocument();
  await waitFor(() => expect(fetch.mock.calls.some(([u]) => u.includes('search=Printer'))).toBe(true));
  await userEvent.click(await screen.findByRole('button', { name: '#4711 Printer is down' }));
  const first = within(await screen.findByRole('dialog', { name: '#4711 Printer is down' }));
  await userEvent.click(first.getByRole('link', { name: 'Havbris AS' }));
  await screen.findByText('Customer view');
  await router.navigate(-1);
  const back = within(await screen.findByRole('dialog', { name: '#4711 Printer is down' }));
  await userEvent.click(back.getByRole('button', { name: 'Close' }));
  await waitFor(() => expect(screen.getByRole('button', { name: '#4711 Printer is down' })).toHaveFocus());
  expect(screen.getByRole('searchbox')).toHaveValue('Printer');
  expect(new URLSearchParams(router.state.location.search).get('mine')).toBe('1');
});

it('only the explicit missing-receipt response unlocks a retry, using the original command id', async () => {
  const slot = JSON.stringify(['ticket-command', 'u1', 'atera', 't1', 'reply']);
  const key = crypto.randomUUID();
  sessionStorage.setItem(slot, key);
  let checks = 0;
  const fetch = api(url => {
    if (url === '/api/v1/actions/by-command/' + key) return ++checks === 1 ? json({}, 503) : json({ code: 'VND_NOT_FOUND' }, 404);
    if (url.endsWith('/actions/preview')) return json({
      previewToken: 'token', system: 'atera', kind: 'ticket.reply', level: 'Standard',
      target: { type: 'ticket', id: '4711', name: '#4711 Printer is down', organizationName: 'Havbris AS' },
      effects: [], block: null, confirmation: { reason: false, typedName: false, freshSignIn: false, holdSeconds: 0 },
    });
    if (url === '/api/v1/actions') return json({ code: 'VND_PREVIEW_STALE' }, 409);
    return null;
  });
  vi.stubGlobal('fetch', fetch);
  render('/tickets?ticket=t1');
  const panel = within(await screen.findByRole('dialog', { name: '#4711 Printer is down' }));
  fireEvent.change(panel.getByRole('textbox', { name: 'Reply' }), { target: { value: 'Synthetic reply' } });
  const send = panel.getByRole('button', { name: 'Send the reply' });
  const check = panel.getByRole('button', { name: 'Check the action log' });
  expect(send).toHaveAttribute('aria-disabled', 'true');
  await userEvent.click(send);
  expect(fetch.mock.calls.some(([u]) => u.endsWith('/actions/preview'))).toBe(false);
  await userEvent.click(check);
  await panel.findByText(/Could not read the log/);
  expect(send).toHaveAttribute('aria-disabled', 'true');
  await userEvent.click(send);
  expect(fetch.mock.calls.some(([u]) => u.endsWith('/actions/preview'))).toBe(false);
  await userEvent.click(check);
  await panel.findByText(/No receipt yet/);
  await userEvent.click(send);
  const ask = within(await screen.findByRole('dialog', { name: 'Reply in #4711' }));
  const confirm = ask.getByRole('button', { name: 'Send the reply' });
  await waitFor(() => expect(confirm).toBeEnabled());
  await userEvent.click(confirm);
  const writes = fetch.mock.calls.filter(([url]) => url === '/api/v1/actions');
  expect(writes).toHaveLength(1);
  expect(JSON.parse(String(writes[0]?.[1]?.body)).commandKey).toBe(key);
  expect(sessionStorage.getItem(slot)).toBeNull();
});
