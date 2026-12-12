import { expect, test, type Locator, type Page } from '@playwright/test';
import { ateraAlert, linkedAteraCustomer, syncAlerts } from './atera';
import { api, createContact, createOrganization, marker, signIn } from './support';

test('two monthly items agree in the phone editor and the released record', async ({ page }) => {
  await signIn(page, 'Crm.Sales');
  const m = marker('Mobile');
  const customer = await createOrganization(page, { name: m + ' AS' });
  await page.goto('/quotes/new?organizationId=' + customer.id + '&organizationName=Example');
  await page.setViewportSize({ width: 320, height: 720 });
  await page.getByRole('textbox', { name: 'Title' }).fill(m);
  const table = page.locator('[data-quote-lines]');
  const fields = (name: string) => table.getByRole('textbox', { name, exact: true });
  await fields('Description').first().fill('Base service');
  await fields('Unit price').first().fill('1000');
  await page.getByRole('button', { name: 'Add line', exact: true }).click();
  await fields('Quantity').nth(1).fill('2');
  await fields('Unit price').nth(1).fill('750');
  await fields('Additional text').nth(1).fill('Extra');
  const create = page.getByRole('button', { name: 'Create quote' }).last();
  await create.click();
  await expect(fields('Description').nth(1)).toBeFocused();
  await expect(fields('Description').nth(1)).toBeInViewport();
  await expect(fields('Unit price').nth(1)).toHaveValue('750');
  await fields('Description').nth(1).fill('Extra seats');
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(table.getByText('NOK 1,500.00', { exact: true }).first()).toBeVisible();
    expect(await table.evaluate(el => el.scrollWidth - el.parentElement!.clientWidth)).toBeLessThanOrEqual(1);
  }
  await expect(page.getByText('NOK 30,000.00', { exact: true }).first()).toBeVisible();
  await create.click();
  await expect(page).toHaveURL(/\/quotes\/[0-9a-f-]{36}$/);
  await page.reload();
  await expect(fields('Unit price')).toHaveCount(2);
  await expect(fields('Unit price').nth(1)).toHaveValue('750');
  await page.getByRole('button', { name: 'Release for sending' }).click();
  await expect(page.getByRole('link', { name: 'Download PDF' })).toBeVisible();
  const saved = await api.get<{ monthlyExVat: number; contractValue: number; lines: { name: string }[] }>(
    page, '/api/v1/sales/quotes/' + page.url().split('/').at(-1));
  expect(saved.lines.map(line => line.name)).toEqual(['Base service', 'Extra seats']);
  expect(saved.monthlyExVat).toBe(2500);
  expect(saved.contractValue).toBe(30000);
});

test('a direct privacy link resolves a verified contact or requires a new selection', async ({ page }) => {
  await signIn(page, 'Crm.Admin');
  const m = marker('Subject');
  const name = m + ' AS';
  const company = await createOrganization(page, { name });
  const { contactId } = await createContact(page, company.id, {
    firstName: 'Mia', lastName: m, email: m.toLowerCase() + '@example.invalid', phone: '41 00 00 00',
  });
  const path = '/admin/privacy/new?subjectKind=Contact&subjectId=' + contactId;
  await page.goto(path);
  const form = page.locator('main form');
  await expect(form.getByText('Mia ' + m, { exact: true })).toBeVisible();
  await expect(form.getByText(name, { exact: true })).toBeVisible();
  expect(page.url()).not.toContain(m);
  await page.route('**/api/v1/customers/contacts/' + contactId, route => route.fulfill({ status: 503, json: { status: 503 } }));
  await page.goto(path);
  await expect(page.getByText(/We could not verify the name/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open the request' })).toHaveCount(0);
});

async function roundTrip(page: Page, trigger: Locator, id: string) {
  await trigger.focus();
  await trigger.press('Enter');
  const section = page.locator('#' + id);
  await expect(section).toBeFocused();
  await expect(section).toBeInViewport();
  await section.getByRole('button', { name: 'Back to overview' }).press('Enter');
  await expect(trigger).toBeFocused();
  await expect(trigger).toBeInViewport();
}

test('keyboard shortcuts reach each integration section and return to the invoking control', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, 'Crm.Admin', '/admin/integrations');
  for (const id of ['exceptions', 'jobs', 'delivery', 'runs']) {
    await roundTrip(page, page.locator('[data-jump-to="' + id + '"]'), id);
  }
});

test('two critical alerts have a focused list and direct access to the first alert', async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, 'Crm.Admin');
  const customer = await linkedAteraCustomer(page, 'Drift');
  for (const hoursAgo of [1, 3]) {
    await ateraAlert(page, customer, { Title: customer.marker + ' outage ' + hoursAgo, Severity: 'Critical', hoursAgo });
  }
  await syncAlerts(page, customer, 2);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/organizations/' + customer.organizationId + '?tab=drift');
  const first = page.getByRole('button', { name: new RegExp('Open critical alert.*' + customer.marker + ' outage 1') });
  await expect(first).toBeVisible();
  await roundTrip(page, page.locator('[data-jump-to="drift-alerts"]').first(), 'drift-alerts');
  await first.click();
  await expect(page).toHaveURL(/[?&]alert=/);
  await expect(page.getByRole('dialog').getByText(customer.marker + ' outage 1', { exact: true }).first()).toBeVisible();
});

test('Today returns from a previous week on Monday and Saturday, with earlier empty days available', async ({ page }) => {
  await signIn(page, 'Crm.Technician');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/api/v1/time/entries?*', route => route.fulfill({ json: {
    items: [], nextCursor: null, summary: { hours: 0, billableHours: 0, approvedHours: 0 },
  } }));
  for (const date of ['2026-12-07', '2026-12-12']) {
    await page.clock.setFixedTime(new Date(date + 'T12:00:00Z'));
    await page.goto('/time');
    const target = page.locator('#day-' + date);
    const earlier = page.getByRole('button', { name: /Earlier empty days/ });
    await expect(target).toBeVisible();
    if (date.endsWith('12')) {
      const monday = page.locator('#day-2026-12-07');
      await expect(monday).toBeHidden();
      await earlier.click();
      await expect(monday).toBeVisible();
    } else await expect(earlier).toHaveCount(0);
    await page.getByRole('button', { name: 'Previous week' }).click();
    await expect(page.locator('#day-2026-11-30')).toBeVisible();
    await page.getByRole('button', { name: /^Today\b/ }).click();
    await expect(target).toBeFocused();
    await expect(target).toBeInViewport();
  }
});

test('on a phone long job and run lists open in short pages and retain access to the rest', async ({ page }) => {
  const jobs = Array.from({ length: 12 }, (_, i) => ({
    id: 'Fixture job ' + (i + 1), cron: '0 * * * *', timeZone: 'Europe/Oslo', nextExecution: null,
    lastExecution: null, lastState: null, error: null,
  }));
  await page.route('**/api/v1/integrations/jobs', route => route.fulfill({ json: jobs }));
  await page.route('**/api/v1/integrations/runs*', route => {
    const params = new URL(route.request().url()).searchParams;
    const offset = Number(params.get('cursor') ?? 0);
    const end = offset + Number(params.get('limit') ?? 50);
    const items = jobs.slice(offset, end).map(job => ({
      id: job.id, job: job.id, system: 'atera', status: 'Succeeded', startedAt: '2026-12-11T09:00:00Z',
      finishedAt: '2026-12-11T09:01:00Z', read: 1, changed: 0, failed: 0, message: null,
    }));
    return route.fulfill({ json: { items, totalCount: jobs.length, nextCursor: end < jobs.length ? String(end) : null } });
  });
  await page.setViewportSize({ width: 360, height: 800 });
  await signIn(page, 'Crm.Admin', '/admin/integrations');
  for (const section of ['jobs', 'runs']) {
    const panel = page.locator('#' + section);
    const rows = panel.locator('tbody tr');
    await expect(rows).toHaveCount(5);
    const more = panel.getByRole('button', { name: 'Load more' });
    await more.click();
    await expect(rows).toHaveCount(10);
    await more.click();
    await expect(rows).toHaveCount(12);
    await expect(more).toHaveCount(0);
  }
  const jobsPanel = page.locator('#jobs');
  const search = jobsPanel.getByRole('searchbox', { name: 'Find a scheduled job' });
  await search.fill('job 12');
  await expect(jobsPanel.locator('tbody tr')).toHaveCount(1);
  await expect(jobsPanel.getByText('Fixture job 12', { exact: true })).toBeVisible();
  await search.fill('');
  await expect(jobsPanel.locator('tbody tr')).toHaveCount(5);
});
