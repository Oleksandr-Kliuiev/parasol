import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { SearchResponse } from '../api/types';
import { renderRoutes, testUser } from '../test/renderWithProviders';
import { GlobalSearch } from './GlobalSearch';

const response: SearchResponse = {
  query: 'fjord',
  groups: [
    { group: 'organizations', items: [{ id: 'o1', title: 'Fjord IT AS', subtitle: '923 609 016 · Oslo', url: '/organizations/o1' }] },
    { group: 'contacts', items: [{ id: 'c1', title: 'Kari Fjord', subtitle: 'Fjord IT AS', url: '/contacts/c1' }] },
  ],
};

afterEach(() => vi.unstubAllGlobals());

describe('GlobalSearch', () => {
  it('opens a permitted ticket by #number and keeps bare numbers available for organization search', async () => {
    const fetch = vi.fn(async (url: string) => new Response(JSON.stringify(url.includes('/service/tickets')
      ? { items: [{ id: 'ticket-id', externalId: 756198, title: 'Filserveren', organizationName: 'Synthetic AS', status: 'Open' }] }
      : { groups: [] })));
    vi.stubGlobal('fetch', fetch);
    const { router } = renderRoutes([{ path: '*', element: <GlobalSearch /> }], '/', testUser(['service.read', 'customers.read']));
    const box = screen.getByRole('combobox');
    await userEvent.type(box, '#756198');
    expect(await screen.findByRole('option', { name: /Filserveren.*Synthetic AS.*Open/ })).toBeVisible();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(router.state.location.pathname + router.state.location.search).toBe('/tickets?show=all&search=756198&ticket=ticket-id'));
    await userEvent.type(box, '756198{Enter}');
    await waitFor(() => expect(router.state.location.pathname).toBe('/organizations'));
  });

  it('does not query or offer tickets without service access', async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ groups: [] })));
    vi.stubGlobal('fetch', fetch);
    renderRoutes([{ path: '*', element: <GlobalSearch /> }], '/', testUser(['customers.read']));
    await userEvent.type(screen.getByRole('combobox'), '#756198');
    await waitFor(() => expect(fetch).toHaveBeenCalledOnce());
    expect(fetch).toHaveBeenCalledWith('/api/v1/search?q=%23756198&take=6', expect.anything());
    expect(screen.queryByText(/Find ticket/)).toBeNull();
  });

  it('shows grouped results and opens the selected one with the keyboard', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify(response), { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    const user = userEvent.setup();
    const { router } = renderRoutes([{ path: '*', element: <GlobalSearch /> }], '/');

    await user.type(screen.getByRole('combobox', { name: 'Search Parasoll' }), 'fjord');

    const options = await screen.findAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual(['Fjord IT AS923 609 016 · Oslo', 'Kari FjordFjord IT AS']);
    expect(screen.getByText('Contacts')).toBeInTheDocument();
    expect(fetch.mock.calls.at(-1)![0]).toBe('/api/v1/search?q=fjord&take=6');

    await user.keyboard('{ArrowDown}{ArrowDown}{Enter}');
    await waitFor(() => expect(router.state.location.pathname).toBe('/contacts/c1'));
  });

  it('Enter without a selection searches the organization list', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ query: 'x', groups: [] }), { status: 200 })));
    const user = userEvent.setup();
    const { router } = renderRoutes([{ path: '*', element: <GlobalSearch /> }], '/');

    await user.type(screen.getByRole('combobox', { name: 'Search Parasoll' }), 'nordlys{Enter}');

    await waitFor(() => expect(router.state.location.pathname + router.state.location.search).toBe('/organizations?search=nordlys'));
  });

  it('offers the menu entries the user may open as "Go to" commands and opens one with the keyboard', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ query: 'bil', groups: [] }), { status: 200 })));
    const user = userEvent.setup();
    const { router } = renderRoutes([{ path: '*', element: <GlobalSearch /> }], '/', testUser(['customers.read', 'billing.read']));

    await user.type(screen.getByRole('combobox', { name: 'Search Parasoll' }), 'in');

    const options = await screen.findAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual(['BillingFinance', 'InvoicesFinance']);
    expect(screen.getByRole('group', { name: 'Go to' })).toBeInTheDocument();

    await user.keyboard('{ArrowDown}{ArrowDown}{Enter}');
    await waitFor(() => expect(router.state.location.pathname).toBe('/billing/invoices'));
  });

  it('never offers an entry the user has no right to open', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ query: 'bil', groups: [] }), { status: 200 })));
    const user = userEvent.setup();
    renderRoutes([{ path: '*', element: <GlobalSearch /> }], '/', testUser(['customers.read']));

    await user.type(screen.getByRole('combobox', { name: 'Search Parasoll' }), 'billing');

    expect(await within(await screen.findByRole('listbox')).findByText('Nothing found.')).toBeInTheDocument();
    // The same words reach screen readers through the status beside the list.
    expect(screen.getByRole('status')).toHaveTextContent('Nothing found.');
    expect(screen.queryByRole('option')).toBeNull();
  });
});

it('never navigates to the previous customer during the debounce window', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(response))));
  const user = userEvent.setup();
  const { router } = renderRoutes([{ path: '*', element: <GlobalSearch /> }], '/');
  const box = screen.getByRole('combobox', { name: 'Search Parasoll' });
  await user.type(box, 'fjord'); await screen.findAllByRole('option');
  await user.clear(box); await user.type(box, 'oslo');
  expect(screen.queryByText('Fjord IT AS')).toBeNull();
  await user.keyboard('{ArrowDown}{Enter}');
  expect(router.state.location.pathname + router.state.location.search).toBe('/organizations?search=oslo');
});
