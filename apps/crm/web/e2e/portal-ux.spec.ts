import { expect, test } from '@playwright/test';
import { api, createOrganization, marker, signIn } from './support';

test('quote save survives a lost response, protects edits and releases the reviewed price', { tag: '@critical' }, async ({ page }) => {
  test.setTimeout(100_000);
  const m = marker('Price');
  await signIn(page, 'Crm.Sales');
  const customer = await createOrganization(page, { name: m + ' Example AS' });
  await page.goto('/quotes/new?organizationId=' + customer.id + '&organizationName=Example');
  await page.getByRole('textbox', { name: 'Title' }).fill(m);
  const price = page.getByRole('textbox', { name: 'Unit price' });
  const create = page.getByRole('button', { name: 'Create quote' });
  await price.fill('500');
  await create.click();
  const description = page.getByRole('textbox', { name: 'Description', exact: true });
  await expect(description).toBeFocused();
  await description.fill('Support');
  await price.fill('1.250,00');
  await create.click();
  await expect(price).toBeFocused();
  await price.fill('1 250,00');

  let posts = 0;
  await page.route('**/api/v1/sales/quotes', async route => {
    if (route.request().method() !== 'POST') return route.continue();
    posts++;
    const response = await route.fetch();
    expect(response.status()).toBe(201);
    await route.abort('failed');
  });
  await create.click();
  await expect(page.getByText(/Quote saved. Open the existing quote/)).toBeVisible();
  await expect(create).toBeDisabled();
  page.once('dialog', dialog => { void dialog.accept(); });
  await page.reload();
  await expect(page.getByText(/Quote saved. Open the existing quote/)).toBeVisible();
  await expect(create).toBeDisabled();
  await page.getByRole('button', { name: /^T-\d+/ }).click();
  await expect(page).toHaveURL(/\/quotes\/[0-9a-f-]{36}$/);
  const id = page.url().split('/').at(-1)!;
  const release = page.getByRole('button', { name: 'Release for sending' });
  await expect(release).toBeVisible();
  await price.fill('2000');
  await expect(release).toBeHidden();
  await page.getByRole('button', { name: 'Save and review' }).click();
  await expect(release).toBeVisible();
  await expect(page.getByRole('region', { name: 'Total' }).getByText('NOK 2,000.00')).toBeVisible();
  const submit = page.waitForRequest(req => req.url().endsWith('/' + id + '/submit'));
  await release.click();
  expect((await submit).headers()['if-match']).toBeTruthy();
  await expect(page.getByRole('link', { name: 'Download PDF' })).toBeVisible();
  const saved = await api.get<{ number: string; status: string; monthlyExVat: number }>(page, '/api/v1/sales/quotes/' + id);
  expect(saved.status).toBe('Ready');
  expect(saved.monthlyExVat).toBe(2000);
  expect(posts).toBe(1);
  await page.goto('/quotes');
  const search = page.locator('#quotes-search');
  await search.fill(m);
  await page.waitForResponse(r => r.url().includes('/sales/quotes?') && r.url().includes(m));
  const link = page.getByRole('link', { name: saved.number, exact: true });
  await link.click();
  await expect(price).toHaveValue('2000');
  await page.goBack();
  await expect(search).toHaveValue(m);
  await expect(link).toBeFocused();
});

test('a project draft survives Escape and an explicit cancel asks before discarding', async ({ page }) => {
  await signIn(page, 'Crm.Admin');
  await page.getByRole('link', { name: 'Projects', exact: true }).first().click();
  await page.getByRole('button', { name: 'New project' }).click();
  const field = page.getByRole('textbox', { name: 'Name', exact: true });
  await field.fill('Unsaved project');
  await field.press('Escape');
  const keep = page.getByRole('button', { name: 'Keep editing' });
  await expect(keep).toBeVisible();
  await keep.click();
  await expect(page.locator('.fui-DialogSurface')).toHaveCount(1);
  await expect(field).toBeFocused();
  await expect(field).toHaveValue('Unsaved project');
  await page.goBack();
  await expect(keep).toBeVisible();
  await keep.click();
  await expect(page.locator('.fui-DialogSurface')).toHaveCount(1);
  await expect(field).toHaveValue('Unsaved project');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('button', { name: 'Discard', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('unknown tabs recover without dropping other parameters, and invalid SKU gets focus', async ({ page }) => {
  await signIn(page, 'Crm.Admin', '/catalog?tab=prices&context=keep');
  await expect(page).toHaveURL(/\/catalog\?context=keep$/);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'New product' }).click();
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Service');
  await page.getByRole('textbox', { name: 'List price' }).fill('250');
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  const sku = page.getByRole('textbox', { name: 'SKU' });
  await expect(sku).toBeFocused();
  await expect(sku).toBeInViewport();
});

test('quote fields and totals fit the same mobile card', async ({ page }) => {
  await signIn(page, 'Crm.Sales', '/quotes/new');
  await page.setViewportSize({ width: 390, height: 844 });
  const table = page.locator('[data-quote-lines]');
  await page.getByRole('textbox', { name: 'Description', exact: true }).fill('Support');
  await page.getByRole('textbox', { name: 'Unit price' }).fill('150');
  await expect(table.getByText('NOK 150.00')).toBeVisible();
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await table.evaluate(el => el.scrollWidth - el.parentElement!.clientWidth)).toBeLessThanOrEqual(1);
  }
  await expect(page.getByRole('button', { name: 'Create quote' })).toHaveCount(2);
});

test('history restores the local query and the opened row in each list', async ({ page }) => {
  await signIn(page, 'Crm.Admin');
  const m = marker('Find');
  const org = await createOrganization(page, { name: m + ' AS', status: 'Customer' });
  const product = await api.post<{ id: string }>(page, '/api/v1/catalog/products', {
    sku: m + '-UX', name: m + ' Item', type: 'HourlyService', businessLine: 'Consulting', unit: 'Hour',
    billingPeriod: 'OneTime', vatRate: 25, listPrice: 1250, unitCost: 500,
  });
  const contract = await api.post<{ id: string }>(page, '/api/v1/contracts', {
    organizationId: org.id, title: m + ' Contract', type: 'Msp', startDate: '2026-01-01', endDate: '2027-12-31', autoRenew: true,
    renewalTermMonths: 12, noticePeriodDays: 90, invoiceFrequency: 'Monthly', invoiceTiming: 'InAdvance', indexation: false,
  });
  const stages = await api.get<Array<{ id: string; isWon: boolean; isLost: boolean }>>(page, '/api/v1/sales/stages');
  const opportunity = await api.post<{ id: string }>(page, '/api/v1/sales/opportunities', {
    organizationId: org.id, name: m + ' Deal', businessLine: 'Msp', stageId: stages.find(s => !s.isWon && !s.isLost)!.id,
    expectedCloseDate: '2027-01-15', oneOffAmount: 5000, mrr: 2500, termMonths: 12,
  });
  const project = await api.post<{ id: string }>(page, '/api/v1/projects', {
    organizationId: org.id, name: m + ' Project', type: 'Other', billingModel: 'TimeAndMaterial', startDate: '2026-10-01',
    budgetHours: 10, budgetAmount: 0,
  });
  for (const [list, input, path] of [
    ['/organizations', 'organizations', '/organizations/' + org.id],
    ['/catalog', 'products', '/catalog/products/' + product.id],
    ['/contracts', 'contracts', '/contracts/' + contract.id],
    ['/pipeline', 'pipeline', '/sales/opportunities/' + opportunity.id],
    ['/projects', 'projects', '/projects/' + project.id],
  ] as const) {
    await test.step(list, async () => {
      await page.goto(list);
      const box = page.locator('#' + input + '-search');
      await expect(box).toBeVisible();
      const filter = page.waitForResponse(r => r.url().includes('/api/v1/') && r.url().includes('search=' + m));
      await box.fill(m);
      await filter;
      const link = page.locator('main a[href="' + path + '"]').first();
      await expect(link).toBeVisible();
      await link.click();
      await expect(page).toHaveURL(new RegExp(path + '$'));
      await page.goBack();
      await expect(box).toHaveValue(m);
      await expect(link).toBeFocused();
    });
  }
});

test('mobile lead actions stay with the company in cards and remain reachable in table mode', async ({ page }) => {
  await signIn(page, 'Crm.Admin');
  const m = marker('Lead');
  await api.post(page, '/api/v1/sales/leads', { companyName: m + ' Example AS', contactName: 'Synthetic Person', source: 'Portal' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/sales/leads');
  await page.locator('#leads-search').fill(m);
  const row = page.getByRole('row').filter({ hasText: m });
  await expect(row).toBeVisible();
  const edit = row.getByRole('button', { name: /Edit/ });
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(edit).toBeVisible();
    const bounds = (await edit.boundingBox())!;
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
    expect(await row.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  }
  await page.getByRole('button', { name: 'Detailed table' }).click();
  await edit.focus();
  await expect(edit).toBeInViewport({ ratio: 1 });
  await page.getByRole('button', { name: 'Cards with actions' }).click();
  await edit.click();
  await expect(page.getByRole('dialog')).toBeVisible();
});
