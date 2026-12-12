import { expect, test } from '@playwright/test';
import { fitsWidth, seriousViolations, settled } from './atera';
import { createOrganization, marker, signIn } from './support';

test('daily briefing, paused timer, customer overview and weekly checks stay usable on a phone', { tag: '@critical' }, async ({ page }) => {
  test.setTimeout(150_000);
  const writes: string[] = [];
  page.on('request', request => {
    if (request.method() === 'POST' && /\/(assistant\/draft|activities\/source-tasks|time\/entries)$/.test(new URL(request.url()).pathname)) {
      writes.push(request.url());
    }
  });
  await page.setViewportSize({ width: 360, height: 760 });
  await signIn(page, 'Crm.Admin', '/', 'workday');
  await page.getByRole('button', { name: 'Start timer' }).click();
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  const customer = await createOrganization(page, { name: marker('Brief ') + ' AS' });
  await page.goto('/organizations/' + customer.id);
  await page.getByRole('button', { name: 'Add to favorites' }).click();
  await page.getByRole('button', { name: /Customer overview · 360/ }).click();
  await expect(page.getByRole('link', { name: 'Devices and security' })).toBeVisible();
  await settled(page);
  expect(await fitsWidth(page)).toBe(true);
  await page.goto('/');
  await page.getByRole('button', { name: 'Daily briefing and shortcuts' }).click();
  await expect(page.getByRole('button', { name: 'Unpin · ' + customer.name })).toBeVisible();
  await page.getByRole('textbox', { name: 'Find in CRM' }).fill('tickets about VPN');
  await expect(page.getByRole('link', { name: 'Find tickets' })).toHaveAttribute('href', '/tickets?show=all&search=VPN');
  await expect(page.getByRole('button', { name: 'Start automatic assignment' })).toHaveAttribute('aria-pressed', 'false');
  await settled(page);
  expect(await fitsWidth(page)).toBe(true);
  await page.goto('/time');
  await page.getByRole('button', { name: 'Resume', exact: true }).click();
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await page.getByRole('button', { name: 'Reset timer' }).click();
  await page.getByRole('button', { name: 'Reset timer' }).click();
  await expect(page.getByRole('button', { name: 'Start timer' })).toBeVisible();
  const review = page.getByRole('button', { name: /Review the week/ });
  await review.click();
  await page.getByRole('textbox', { name: 'Optional daily target' }).fill('7:30');
  await page.getByRole('textbox', { name: /^PowerOffice / }).first().fill('0');
  await expect(page.getByText('Days compared · 1 / 7')).toBeVisible();
  await settled(page);
  expect(await fitsWidth(page)).toBe(true);
  expect(await seriousViolations(page, 'main')).toEqual([]);
  await page.goto('/dashboard');
  await page.getByRole('button', { name: 'Weekly report and follow-up' }).click();
  await expect(page.getByRole('button', { name: 'Download internal report (.txt)' })).toBeEnabled();
  expect(await fitsWidth(page)).toBe(true);
  expect(writes).toEqual([]);
});
