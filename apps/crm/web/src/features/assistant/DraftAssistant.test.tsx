import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { page, renderRoutes, testUser } from '../../test/renderWithProviders';
import type { TicketDetail, TicketComment } from '../service/types';
import { TicketHelp } from './TicketHelp';
import { DraftAssistant } from './DraftAssistant';

afterEach(() => vi.unstubAllGlobals());

it('requires a preview and sends only the edited text to the selected provider before explicit insertion', async () => {
  const onReply = vi.fn();
  const ticket = { title: 'Synthetic network', organizationId: 'example' } as TicketDetail;
  const comments = [{ text: 'Contact employee@example.invalid', isInternal: false, author: 'EndUser' },
    { text: 'Internal notes', isInternal: true, author: 'Technician' }] as TicketComment[];
  const fetch = vi.fn(async (url: string, options: RequestInit) => {
    if (options.method === 'GET' && url === '/api/v1/assistant/providers') return new Response('["OpenAI","Anthropic"]');
    return new Response(JSON.stringify({ text: 'Synthetic response' }));
  });
  vi.stubGlobal('fetch', fetch);
  renderRoutes([page(<TicketHelp ticket={ticket} comments={comments} canWrite onReply={onReply} />)], '/', testUser(['service.read']));
  expect(fetch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'AI assistant' }));
  const field = await screen.findByRole('textbox', { name: 'Text to share' });
  expect(field).toHaveValue('Synthetic network\nCustomer — Contact […]');
  fireEvent.change(field, { target: { value: 'Reviewed summary' } });
  fireEvent.change(screen.getByRole('combobox', { name: 'Provider' }), { target: { value: 'Anthropic' } });
  fireEvent.change(screen.getByRole('combobox', { name: 'Task' }), { target: { value: 'reply' } });
  fireEvent.change(screen.getByRole('combobox', { name: 'Language' }), { target: { value: 'nb' } });
  expect(fetch).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Share with Anthropic and create draft' }));
  await screen.findByText('Synthetic response');
  const [url, request] = fetch.mock.calls[1]!;
  expect(url).toBe('/api/v1/assistant/draft');
  expect(JSON.parse(String(request.body))).toEqual({ provider: 'Anthropic', text: 'Reviewed summary', task: 'reply', language: 'nb', confirmed: true });
  expect(onReply).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Insert in reply without sending' }));
  expect(onReply).toHaveBeenCalledWith('Synthetic response');
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('stays closed without permission or configured credentials', async () => {
  const fetch = vi.fn(async () => new Response('[]'));
  vi.stubGlobal('fetch', fetch);
  const routes = [page(<DraftAssistant text="withheld" modes={['brief']} />)];
  const first = renderRoutes(routes, '/', testUser([]));
  expect(screen.queryByRole('button', { name: 'AI assistant' })).toBeNull();
  first.unmount();
  renderRoutes(routes, '/', testUser(['service.read']));
  fireEvent.click(screen.getByRole('button', { name: 'AI assistant' }));
  await screen.findByText('No AI provider is available. Nothing was shared.');
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(1);
});
