import { expect, test } from '@playwright/test';
import { api, createOrganization, marker, signIn } from './support';

test('entry dialogs preserve edits on Escape and restore the last field', async ({ page }) => {
  test.setTimeout(115_000);
  page.setDefaultTimeout(12_000);
  await signIn(page, 'Crm.Admin');
  const org = await createOrganization(page, { name: marker('Draft') + ' AS', status: 'Customer' });
  const card = '/organizations/' + org.id;
  const contract = await api.post<{ id: string }>(page, '/api/v1/contracts', {
    organizationId: org.id, title: 'Review', type: 'Msp', startDate: '2026-01-01', endDate: '2027-12-31', autoRenew: true,
    renewalTermMonths: 12, noticePeriodDays: 90, invoiceFrequency: 'Monthly', invoiceTiming: 'InAdvance', indexation: false,
  });
  const checks = [
    ['/sales/leads', 'New lead', 'Company'],
    ['/pipeline', 'New deal', 'Name'],
    [card + '?tab=contacts', 'Add contact', 'First name'],
    [card + '?tab=activities', 'Log activity', 'Subject'],
    ['/contracts/sla-policies', 'New SLA policy', 'Name'],
    ['/admin/custom-fields', 'New field', 'Name'],
    ['/billing', 'New run', 'Note'],
    ['/admin/quote-templates', 'New template', 'Name'],
    ['/catalog?tab=price-lists', 'New price list', 'Name'],
    [card + '?tab=contracts', 'New hour bank', 'Name'],
    ['/contracts/' + contract.id, 'Add line', 'Text on invoice'],
    ['/licenses', 'Import from distributor', ''],
  ] as const;
  for (const [url, button, name] of checks) {
    await test.step(button, async () => {
      await page.goto(url);
      const trigger = page.getByRole('button', { name: button, exact: true });
      await expect(trigger).toBeVisible();
      await trigger.click();
      const dialog = page.getByRole('dialog');
      const field = name ? dialog.getByRole('textbox', { name, exact: true }) : dialog.locator('textarea');
      await expect(field).toBeVisible();
      await field.fill('Synthetic draft');
      await field.press('Escape');
      const keep = page.getByRole('button', { name: 'Keep editing', exact: true });
      await expect(keep).toBeVisible();
      await keep.click();
      await expect(field).toHaveValue('Synthetic draft');
      await expect(field).toBeFocused();
      await expect(page.locator('.fui-DialogSurface')).toHaveCount(1);
      await page.mouse.click(24, 24);
      const discard = page.getByRole('button', { name: 'Discard', exact: true });
      await expect(discard).toBeVisible();
      await discard.click();
      await expect(page.locator('.fui-DialogSurface')).toHaveCount(0);
      await expect(dialog).toHaveCount(0);
    });
  }
});

test('unavailable reads are distinct from empty results and can be retried in place', async ({ page }) => {
  test.setTimeout(150_000);
  page.setDefaultTimeout(12_000);
  await signIn(page, 'Crm.Admin');
  const org = await createOrganization(page, { name: marker('Retry') + ' AS', status: 'Customer' });
  const card = '/organizations/' + org.id;
  for (const [url, pattern, problem] of [
    [card + '?tab=contracts', 'contracts/hour-banks*', 'Could not verify existing hour banks'],
    [card, 'integrations/links*', 'Could not check existing links'],
    [card, 'customers/organizations/' + org.id + '/contacts*', 'Primary contact unavailable'],
    ['/time/entries', 'time/periods*', 'Period status unavailable'],
    ['/licenses', 'licensing/attention', 'Could not check license totals'],
    ['/contracts/new', 'catalog/categories', 'Could not verify the price category'],
  ] as const) {
    await test.step(problem, async () => {
      const route = '**/api/v1/' + pattern;
      await page.route(route, req => req.fulfill({ status: 503, json: { status: 503 } }));
      await page.goto(url);
      const warning = page.getByRole('alert').filter({ hasText: problem });
      await expect(warning.first()).toBeVisible();
      if (url === '/time/entries') await expect(page.getByRole('button', { name: /^Close / }).first()).toBeDisabled();
      if (url === '/contracts/new') await expect(page.getByRole('button', { name: 'Create', exact: true })).toBeDisabled();
      if (pattern.includes('links')) await expect(page.getByRole('button', { name: /Create in (Atera|PowerOffice)/ })).toHaveCount(0);
      await page.unroute(route);
      await warning.first().getByRole('button', { name: 'Try again' }).click();
      await expect(warning).toHaveCount(0);
    });
  }
});

test('import is retained between tabs and guarded on exit', async ({ page }) => {
  await signIn(page, 'Crm.Admin', '/admin/migration');
  const csv = page.locator('main textarea');
  await csv.fill('Synthetic,Example');
  await page.getByRole('tab', { name: 'Runs' }).click();
  await page.getByRole('tab', { name: 'Import', exact: true }).click();
  await expect(csv).toHaveValue('Synthetic,Example');
  await page.getByRole('link', { name: 'Projects', exact: true }).first().click();
  await page.getByRole('button', { name: 'Keep editing' }).click();
  await expect(csv).toHaveValue('Synthetic,Example');
});

test('preferences retry separately and retain edits when staying on the page', async ({ page }) => {
  await signIn(page, 'Crm.Admin');
  const route = '**/api/v1/notifications/preferences';
  await page.route(route, req => req.fulfill({ status: 503, json: { status: 503 } }));
  await page.goto('/notifications');
  await page.getByRole('link', { name: 'E-mail settings' }).click();
  await expect(page).toHaveURL(/\/account#notifications$/);
  const panel = page.getByRole('region', { name: 'E-mail and reminders' });
  const retry = panel.getByRole('button', { name: 'Try again' });
  await expect(retry).toBeVisible();
  await page.unroute(route);
  await retry.click();
  const checkbox = panel.getByRole('checkbox', { name: 'Contracts ending' });
  const checked = await checkbox.isChecked();
  await checkbox.click();
  await page.getByRole('link', { name: 'Projects', exact: true }).first().click();
  await page.getByRole('button', { name: 'Keep editing' }).click();
  expect(await checkbox.isChecked()).toBe(!checked);
});
