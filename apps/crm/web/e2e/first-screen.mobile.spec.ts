import { expect, test, type Locator } from '@playwright/test';
import { signIn } from './support';

async function aboveNavigation(row: Locator, viewport: number) {
  await expect(row).toBeVisible();
  await expect(row).toBeInViewport({ ratio: 1 });
  const box = await row.boundingBox();
  expect(box!.y + box!.height).toBeLessThan(viewport - 60);
}

test('the first critical alert and customer are actionable above mobile navigation, SLA keeps all metrics together', async ({ page }) => {
  const now = new Date().toISOString();
  const customer = { id: 'synthetic', name: 'Synthetic AS', city: 'Oslo', orgNumber: null, accountManager: null, status: 'Customer', registryStatus: 'Active' };
  await page.route('**/api/v1/service/alerts/urgent?*', route => route.fulfill({ json: {
    totalCount: 7, critical: 7, warning: 0, reads: [],
    items: Array.from({ length: 5 }, (_, i) => ({ id: 'alert-' + i, title: i ? 'Disk full ' + i : 'Backup failed',
      severity: 'Critical', organizationName: customer.name, createdAt: now, deviceName: 'Server' })),
  } }));
  await page.route(/\/customers\/organizations(\?.*)?$/, route => route.fulfill({ json: { items: [customer], nextCursor: null, totalCount: 1 } }));
  await page.route('**/api/v1/customers/organizations/attention*', route => route.fulfill({ json: {
    asOf: '2026-12-12', total: 3,
    items: Array.from({ length: 3 }, (_, i) => ({
      organization: { id: 'due-' + i, name: 'Due customer ' + i, status: 'Customer', accountManager: null },
      reasons: ['OverdueInvoices'], facts: { work: { open: 0, overdue: 0 }, agreements: { active: 0, nextEnd: null },
        hourBanks: { active: 0, remainingHours: 0, purchasedHours: 0, low: false },
        invoices: { open: 1, overdue: 1, outstanding: 100, overdueAmount: 100 } },
    })),
  } }));
  await page.route('**/api/v1/service/sla-report?*', route => route.fulfill({ json: {
    tickets: 1, withoutSla: 0, responseMetPct: 100, resolutionMetPct: 0,
    organizations: [{ organizationId: customer.id, organizationName: customer.name, tickets: 1, resolved: 0, policyName: 'Office',
      responseMeasured: 1, responseMet: 1, responseMetPct: 100, resolutionMeasured: 0, resolutionMet: 0, resolutionMetPct: 0,
      medianResponseMinutes: 20, breaches: [{ ticketId: 'synthetic', externalId: 701 }], breachCount: 1, openOverdue: 1 }],
  } }));
  await signIn(page, 'Crm.Admin');
  for (const [width, height] of [[390, 844], [320, 640]] as const) {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    const alert = page.locator('#my-day-alerts li').filter({ hasText: 'Backup failed' }).first();
    await aboveNavigation(alert, height);
    await aboveNavigation(page.getByRole('navigation', { name: 'My day sections' }).getByRole('link', { name: 'My tasks' }), height);
    await expect(alert.getByRole('link')).toHaveAccessibleName(/Backup failed.*Synthetic AS/);
    expect((await alert.getByRole('link').boundingBox())!.height).toBeGreaterThanOrEqual(24);
    await expect(alert.getByText('Critical', { exact: true })).toBeVisible();
    await page.goto('/organizations');
    const attention = page.getByRole('button', { name: 'Needs attention (3)', exact: true });
    await expect(attention).toHaveAttribute('aria-expanded', 'false');
    const organization = page.getByRole('list', { name: 'Organizations' }).getByRole('listitem').first();
    await aboveNavigation(organization, height);
    await expect(organization.getByRole('link', { name: 'Synthetic AS' })).toBeVisible();
    await attention.click();
    await expect(page.getByRole('link', { name: 'Due customer 2' })).toBeVisible();
    await attention.click();
    await aboveNavigation(organization, height);
    await page.goto('/service/sla');
    const card = page.getByRole('listitem').filter({ hasText: 'Synthetic AS' });
    await expect(card).toContainText('100');
    await expect(card).toContainText('Office');
    await expect(card).toContainText('#701');
    expect(await card.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
  }
});
