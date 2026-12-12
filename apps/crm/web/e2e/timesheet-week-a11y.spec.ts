import { expect, test } from '@playwright/test';
import { fitsWidth, seriousViolations, settled } from './atera';
import { api, createOrganization, marker, signIn } from './support';

test('a date across New Year and Back from a repeated customer keep the exact entry', { tag: '@critical' }, async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, 'Crm.Admin');
  const customer = await createOrganization(page, { name: marker('Week') + ' AS' });
  const me = await api.get<{ id: string }>(page, '/bff/user');
  const items = ['first', 'second'].map((id, index) => ({
    id, organizationId: customer.id, organizationName: customer.name, technicianId: me.id,
    source: 'Crm', hours: index + 1, billable: true, status: 'New', description: 'Synthetic work ' + id,
    workDate: '2027-01-01', externalTicketId: null, isLocked: false,
  }));
  await page.route('**/api/v1/time/entries?*', route => {
    const selected = new URL(route.request().url()).searchParams.get('from') === '2026-12-28';
    const hours = selected ? 3 : 0;
    return route.fulfill({ json: { items: selected ? items : [], nextCursor: null, totalCount: selected ? 2 : 0,
      summary: { hours, billableHours: hours, approvedHours: 0, newHours: hours } } });
  });
  await page.setViewportSize({ width: 320, height: 680 });
  await page.goto('/time');
  await page.getByRole('button', { name: /Go to date/ }).press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Go to date' });
  await expect(dialog).toBeVisible();
  await dialog.locator('input[type="date"]').fill('2027-01-01');
  await settled(page);
  expect(await fitsWidth(page)).toBe(true);
  expect(await seriousViolations(page, '[role="dialog"]')).toEqual([]);
  await dialog.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(page.locator('#day-2027-01-01')).toBeFocused();
  await expect(page.getByRole('button', { name: /^Week 53,/ })).toBeVisible();
  expect(await fitsWidth(page)).toBe(true);
  const chosen = page.locator('#entry-second').getByRole('link', { name: customer.name });
  await chosen.click();
  await expect(page).toHaveURL(new RegExp('/organizations/' + customer.id));
  await page.goBack();
  await expect(chosen).toBeFocused();
  await expect(chosen).toBeInViewport();
  await expect(page.getByRole('button', { name: /^Week 53,/ })).toBeVisible();
});
