import { expect, test } from '@playwright/test';
import type { Activity } from '../src/features/activities/types';
import { api, createOrganization, marker, signIn } from './support';

test('My tasks searches all pages and reopens an unloaded assignment after reload', { tag: '@critical' }, async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  const user = 'Queue' + marker('').replace(/\d/g, 'z');
  await signIn(page, 'Crm.Admin', '/', user);
  const me = await api.get<{ id: string }>(page, '/bff/user');
  const org = await createOrganization(page, { name: marker('Synthetic Sjøfjord ') });
  const create = (subject: string, dueAt: string) => api.post<Activity>(page, '/api/v1/activities/', {
    type: 'Task', organizationId: org.id, subject, body: 'Synthetic queue detail', priority: 'Normal',
    assigneeId: me.id, dueAt, addToCalendar: false,
  });
  const target = await create('Inspect printer', '2050-02-01T10:00:00Z');
  for (let i = 0; i < 10; i++) await create('Check device ' + i, '2050-01-01T10:00:00Z');
  await page.goto('/?section=tasks');
  const panel = page.getByRole('region', { name: 'My tasks', exact: true });
  const search = panel.getByRole('searchbox', { name: 'Search by task or customer' });
  await expect(panel.getByText('Showing 10 of 11')).toBeVisible();
  await expect(panel.getByText(target.subject)).toHaveCount(0);
  await search.fill('sjØfjord');
  await expect(panel.getByText('Showing 10 of 11')).toBeVisible();
  await panel.getByRole('button', { name: 'Load more' }).click();
  await expect(panel.getByText('Showing 11 of 11')).toBeVisible();
  await search.fill('printer fjord');
  await expect(panel.getByText('Showing 1 of 1')).toBeVisible();
  expect(page.url()).not.toContain('printer');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const details = panel.getByRole('button', { name: 'Details of Inspect printer' });
  await details.focus(); await page.keyboard.press('Enter');
  const drawer = page.getByRole('dialog', { name: target.subject });
  await expect(drawer.getByText(target.body!)).toBeVisible();
  await page.goBack();
  await expect(drawer).toHaveCount(0);
  await expect(details).toBeFocused();
  await expect(search).toHaveValue('printer fjord');
  await search.press('Escape'); await expect(search).toBeFocused();
  await expect(panel.getByText('Showing 10 of 11')).toBeVisible();

  const reads: string[] = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (request.method() === 'GET' && url.pathname.startsWith('/api/v1/activities/')) reads.push(url.pathname + url.search);
  });
  const address = '/?section=tasks&task=' + target.id;
  await page.goto(address);
  await expect(drawer.getByText(target.body!)).toBeVisible();
  await expect(drawer.getByRole('button', { name: 'Close', exact: true })).toBeFocused();
  await page.reload(); await expect(drawer.getByText(target.body!)).toBeVisible();
  await expect(drawer.getByRole('button', { name: 'Close', exact: true })).toBeFocused();
  expect(reads.some(url => url.includes('cursor='))).toBe(false);
  expect(reads).toContain('/api/v1/activities/personal/' + target.id);
  await drawer.getByRole('button', { name: 'Mark as done: Inspect printer' }).click();
  await expect(drawer).toHaveCount(0);
  await expect(page).toHaveURL(/\?section=tasks#my-day-tasks$/);
  await expect(page.locator('#my-day-tasks')).toBeFocused();
  await expect(panel.getByText('Showing 10 of 10')).toBeVisible();
  await page.goto(address);
  await expect(page.getByRole('dialog', { name: 'Task not in your open list' })).toBeVisible();
});
