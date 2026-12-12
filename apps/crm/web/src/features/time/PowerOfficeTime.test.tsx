import { afterEach, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { page, renderRoutes, testUser } from '../../test/renderWithProviders';
import { PowerOfficeDialog } from './PowerOfficeTime';

afterEach(() => vi.unstubAllGlobals());
const entryId = '2237000f-19dd-446a-ae57-47d02dd6e631';
const preview = 'Synthetic customer · Ordinary · 0.75 h · NOK 750/h';
const request = { system: 'poweroffice', kind: 'time.record', targetType: 'time-entry', targetId: entryId, parameters: { reviewId: 'review' } };
const json = (data: unknown) => new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } });
function open(clear: (id: string | null) => void = () => undefined) {
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    if (url.includes('/time/entries?')) return json({ items: [
      { id: 'unrelated', organizationName: 'Other AS', workDate: '2026-12-12', hours: 0.75 },
      { id: entryId, organizationName: 'Match AS', workDate: '2026-12-12', hours: 0.75, externalTicketId: 7123 },
    ], nextCursor: null });
    if (url.endsWith('/choices')) return json({ workDate: '2026-12-12', activities: [{ id: 12, name: 'Support', requiresExternalComment: true }] });
    if (url.endsWith('/prepare')) return json({ preview, reviewId: 'review' });
    if (url.endsWith('/preview')) return json({ ...request, previewToken: 'synthetic', target: { name: '0.75 h' },
      effects: [], block: null, confirmation: { reason: false, typedName: false } });
    if (url.endsWith('/actions') && init.method === 'POST') return json({ ...request, id: 'done', status: 'Succeeded', outcomeCode: 'VND_POWER_DONE' });
    return json({});
  });
  vi.stubGlobal('fetch', fetch);
  renderRoutes([page(<PowerOfficeDialog selected={null} clear={clear} />)], '/?powerOffice=' + entryId, testUser(['time.own']));
  return fetch;
}

it('shows the original preview and accepts only an explicit confirmation with no employee notes in the action', async () => {
  const fetch = open();
  await userEvent.selectOptions(await screen.findByRole('combobox', { name: /PowerOffice activity/ }), '12');
  const prepare = screen.getByRole('button', { name: 'Get PowerOffice preview' });
  expect(screen.getByText(/Match AS.*0.75.*#7123/)).toBeVisible();
  expect(screen.queryByText(/Other AS/)).not.toBeInTheDocument();
  expect(prepare).toBeDisabled();
  await userEvent.type(screen.getByRole('textbox', { name: /Invoice comment/ }), 'Public');
  await userEvent.type(screen.getByRole('textbox', { name: /Internal comment/ }), 'Private');
  await userEvent.click(prepare);
  expect(await screen.findByText(preview)).toBeVisible();
  const sends = () => fetch.mock.calls.filter(([url]) => url.endsWith('/actions'));
  expect(sends()).toHaveLength(0);
  expect(JSON.parse(String(fetch.mock.calls.find(([url]) => url.endsWith('/prepare'))![1].body)))
    .toEqual({ activityId: 12, comment: 'Public', internalComment: 'Private', projectId: null });
  await userEvent.click(screen.getByRole('button', { name: 'Confirm and send to PowerOffice' }));
  await waitFor(() => expect(sends()).toHaveLength(1));
  expect(JSON.parse(String(sends()[0]![1].body))).toMatchObject(request);
  expect(String(sends()[0]![1].body)).not.toContain('Private');
});

it('returns the saved row to the timesheet without submitting on cancel', async () => {
  const clear = vi.fn();
  const fetch = open(clear);
  await screen.findByRole('combobox', { name: /PowerOffice activity/ });
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(clear).toHaveBeenCalledExactlyOnceWith(entryId);
  expect(fetch.mock.calls.some(([url]) => url.endsWith('/actions') || url.endsWith('/prepare'))).toBe(false);
  expect(fetch.mock.calls.some(([url]) => url.endsWith('/cancel'))).toBe(true);
});

it('releases the review when the confirmation closes with Escape', async () => {
  const fetch = open();
  await userEvent.selectOptions(await screen.findByRole('combobox', { name: /PowerOffice activity/ }), '12');
  await userEvent.type(screen.getByRole('textbox', { name: /Invoice comment/ }), 'Public');
  await userEvent.click(screen.getByRole('button', { name: 'Get PowerOffice preview' }));
  await screen.findByText(preview);
  await userEvent.keyboard('{Escape}');
  expect(await screen.findByRole('button', { name: 'Keep editing' })).toBeVisible();
  expect(fetch.mock.calls.some(([url]) => url.endsWith('/cancel'))).toBe(false);
  await userEvent.click(screen.getByRole('button', { name: 'Discard' }));
  await waitFor(() => expect(fetch.mock.calls.some(([url]) => url.endsWith('/cancel'))).toBe(true));
  expect(fetch.mock.calls.some(([url]) => url.endsWith('/actions'))).toBe(false);
});
