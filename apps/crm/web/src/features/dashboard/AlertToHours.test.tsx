import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { page, renderRoutes, testUser } from '../../test/renderWithProviders';
import { alertPage, syntheticAlert } from '../../test/alerts';
import { syntheticActivity } from '../../test/activities';
import { MyDayPage } from './MyDayPage';
import { AlertQueuePage } from '../service/alerts/AlertQueuePage';
import { association, auxiliary, json, pageOf, ticket } from '../activities/taskTicketTestFixture';

afterEach(() => vi.unstubAllGlobals());

it.each([false, true])('alert → saved ticket → hours → explicit completion, narrow layout %s', async narrow => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === (narrow ? '(max-width: 600px)' : '(min-width: 1101px)'),
    media: query, addEventListener: () => {}, removeEventListener: () => {},
  }));
  const alert = syntheticAlert({ organizationId: ticket.organizationId, organizationName: 'Synthetic customer' });
  const activity = syntheticActivity('task-one', { subject: alert.title, priority: 'High' });
  const linkedTask = { ...activity, isAvailable: true };
  let made = false; let linked = false; let saved = false; let done = false;
  const writes: { path: string; body: unknown; headers?: HeadersInit }[] = [];
  const unknown: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const path = url.split('?')[0]!;
    if (init.method && init.method !== 'GET' && !path.endsWith('/lookup')) {
      writes.push({ path, body: init.body ? JSON.parse(String(init.body)) : null, headers: init.headers });
    }
    if (path.endsWith('alerts/urgent') || path.endsWith('/alerts')) return json(alertPage([alert]));
    if (path.endsWith('/alerts/a1')) return json(alert);
    if (path.endsWith('/source-tasks/lookup')) return json({ items: made ? [{ alertId: 'a1', task: linkedTask }] : [] });
    if (path.endsWith('/source-tasks/preview')) return json({ alert, fingerprint: 'b'.repeat(64), subject: alert.title,
      priority: 'High', task: made ? linkedTask : null, canCreate: !made });
    if (path.endsWith('/source-tasks')) { made = true; return json({ status: 'CREATED', task: linkedTask }); }
    if (path.endsWith('/source')) return json({ task: linkedTask, alert });
    if (path.endsWith('/activities/')) {
      const items = made ? [{ ...activity, status: done ? 'Done' : 'Open', etag: linked ? '"linked-version"' : '"old-version"' }] : [];
      return json({ items, totalCount: items.length, nextCursor: null });
    }
    if (path.endsWith('/identity/users')) return json({ items: [], nextCursor: null, totalCount: 0 });
    if (path.endsWith('/ticket')) {
      if (init.method === 'PUT') linked = true;
      return json(association(linked ? ticket : null));
    }
    if (path.endsWith('/work-tickets')) return pageOf();
    if (path.endsWith('/time/entries') && init.method === 'POST') { saved = true; return json({ id: 'time-record' }, 201); }
    if (path.endsWith('/time/entries')) return json({ items: [], summary: { hours: saved ? 0.75 : 0, billableHours: 0, newHours: 0 },
      nextCursor: null, totalCount: 0 });
    if (path.endsWith('/actions/kinds')) return json([]);
    if (path === '/api/v1/actions' && (init.method ?? 'GET') === 'GET') return json({ items: [], nextCursor: null, totalCount: 0 });
    if (path.endsWith('/complete')) { done = true; return json({ ...activity, status: 'Done' }); }
    const result = auxiliary(url);
    if (result) return result;
    unknown.push(path); return json({}, 404);
  }));
  renderRoutes([page(<MyDayPage />, '/'), page(<AlertQueuePage />, '/alerts')], '/',
    testUser(['customers.read', 'activities.read', 'activities.write', 'service.read', 'service.write', 'time.own']));

  let count = 0;
  const click = async (element: HTMLElement) => { element.focus(); await userEvent.click(element); count++; };
  await click(await screen.findByRole('link', { name: /Disk almost full/ }));
  const drawer = within(await screen.findByRole('dialog', { name: alert.title }));
  await click(await drawer.findByRole('button', { name: 'Assign' }));
  const assign = within(await screen.findByRole('dialog', { name: 'Assign alert' }));
  await click(await assign.findByRole('button', { name: 'Create task' }));
  await click(await assign.findByRole('button', { name: 'Choose a ticket and register hours' }));
  await click(await screen.findByRole('radio', { name: /#701/ }));
  await click(await screen.findByRole('button', { name: 'Link #701 and register hours' }));
  const form = within(await screen.findByRole('dialog', { name: 'Register hours' }));
  expect(form.getByRole('textbox', { name: 'Organization' })).toHaveValue('Synthetic customer');
  expect(form.getByRole('textbox', { name: 'Ticket' })).toHaveValue('#701 · Synthetic saved ticket');
  for (const [name, value] of [['Hours', '45 min'], ['Description', 'Checked disk']] as const) {
    fireEvent.change(form.getByRole('textbox', { name }), { target: { value } });
  }
  await click(form.getByRole('button', { name: 'Register hours' }));
  const finish = await screen.findByRole('button', { name: 'Complete task' });
  expect(done).toBe(false);
  expect(writes[2]?.body).toMatchObject({ organizationId: ticket.organizationId, ticketId: ticket.id,
    externalTicketId: 701, sourceActivityId: 'task-one', hours: 0.75 });
  await click(finish);
  await waitFor(() => expect(done).toBe(true));
  expect(writes).toHaveLength(4);
  expect(writes[3]?.headers).toMatchObject({ 'If-Match': '"linked-version"' });
  expect(unknown).toEqual([]);
  expect(count).toBe(8);
}, 15000);
