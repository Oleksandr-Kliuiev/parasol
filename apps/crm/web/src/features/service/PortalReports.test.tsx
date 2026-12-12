import { afterEach, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { page, renderRoutes, testUser } from '../../test/renderWithProviders';
import { MarginsPage } from '../reports/MarginsPage';
import { SlaReportPage } from './SlaReportPage';

afterEach(() => vi.unstubAllGlobals());

const period = { periodStart: '2026-09-01', periodEnd: '2026-09-30' };
const json = (data: unknown) => new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } });

it('distinguishes a missing resolution sample from 0% met and lists open overdue separately', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => json({
    ...period, tickets: 1, withoutSla: 0, responseMetPct: 100, resolutionMetPct: 0,
    organizations: [{ organizationId: 'o1', organizationName: 'Test', tickets: 1, resolved: 0, policyName: 'Office',
      responseMeasured: 1, responseMet: 1, responseMetPct: 100, resolutionMeasured: 0, resolutionMet: 0, resolutionMetPct: 0,
      medianResponseMinutes: 20, breaches: [], breachCount: 0, openOverdue: 1 }],
  })));
  renderRoutes([page(<SlaReportPage />)], '/', testUser(['service.read']));
  expect(await screen.findByText('No measurements')).toBeVisible();
  expect(screen.getByText('1 of 1 · target 95%')).toBeVisible();
  expect(screen.getAllByText('Open past deadline · 1').length).toBeGreaterThan(0);
  expect(screen.queryByText(/^0([.,]0)? %$/)).toBeNull();
});

it('keeps the complete subtotal and the missing-cost filter separate from the provisional total', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => json({
    ...period, customers: 2, withoutLicenseCost: 1, revenue: 11000, cost: 300, hourlyCost: 100, margin: 10700,
    rows: [
      { organizationId: 'o1', organizationName: 'Missing', hours: 0, revenue: 10000, margin: 10000, costIncomplete: true },
      { organizationId: 'o2', organizationName: 'Complete', hours: 3, revenue: 1000, margin: 700, costIncomplete: false },
    ],
  })));
  renderRoutes([page(<MarginsPage />)], '/');
  expect(await screen.findByText(/^Provisional/)).toBeVisible();
  expect(screen.getByText(/Margin with complete costs \(1 of 2\)/)).toHaveTextContent(/700/);
  expect(screen.getByRole('link', { name: 'Complete' })).toBeVisible();
  await userEvent.click(screen.getByRole('checkbox', { name: 'Show only missing costs' }));
  expect(screen.queryByRole('link', { name: 'Complete' })).toBeNull();
  expect(screen.getByRole('link', { name: 'Missing' })).toBeVisible();
  expect(screen.getByText(/Margin with complete costs/)).toHaveTextContent(/700/);
});
