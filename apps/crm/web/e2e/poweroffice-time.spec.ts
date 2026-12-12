import { expect, test } from '@playwright/test';
import { signIn } from './support';

// Simulate the CRM response after Visma has returned to the timesheet. No account, grant, external
// request or writable vendor is used. PowerOfficeTimeTests exercises the real BFF, cookie and queue.
test('PowerOffice review on a phone requires a project and an explicit decision', { tag: '@critical' }, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, 'Crm.Technician', '/time');
  const id = '7ac4bbb9-86d1-46f0-b8c0-f7ae575ca912';
  const reviewId = '3b526fa9-28db-40a7-a6ff-348089661431';
  const base = '**/api/v1/time/poweroffice/' + id;
  const preview = 'Example AS · Support · 0.75 h · NOK 750/h';
  const request = { system: 'poweroffice', kind: 'time.record', targetType: 'time-entry', targetId: id, parameters: { reviewId } };
  const action = { ...request, id: '04b82fd2-c795-4808-a414-52ced3d13cf3', status: 'Succeeded', outcomeCode: 'VND_POWER_DONE' };
  const commands: unknown[] = [];
  let cancellations = 0;
  const preparations: unknown[] = [];
  await page.route('**/api/v1/time/entries?*', route => route.fulfill({ json: {
    items: [{ id, organizationId: 'org', organizationName: 'Example AS', source: 'Crm', workDate: '2026-12-12', hours: 0.75,
      billable: true, status: 'New', externalTicketId: 7123 }], nextCursor: null, summary: { hours: 0.75, billableHours: 0.75, approvedHours: 0 },
  } }));
  await page.route(base + '/choices*', route => route.fulfill({ json: {
    workDate: '2026-12-12',
    activities: [{ id: 12, name: 'Support', requiresProject: true, requiresExternalComment: true, requiresInternalComment: false }],
    projects: [{ id: 94, name: 'Service' }],
  } }));
  await page.route(base + '/cancel', route => { cancellations++; return route.fulfill({ json: {} }); });
  await page.route(base + '/prepare', route => {
    preparations.push(route.request().postDataJSON());
    return route.fulfill({ json: { preview, reviewId } });
  });
  await page.route('**/api/v1/actions/preview', route => route.fulfill({ json: { ...request, level: 'Standard',
    previewToken: 'synthetic', target: { name: '0.75 h' }, effects: [], block: null, confirmation: { reason: false, typedName: false },
  } }));
  await page.route('**/api/v1/actions/' + action.id, route => route.fulfill({ json: action }));
  await page.route('**/api/v1/actions', route => {
    commands.push(route.request().postDataJSON());
    return route.fulfill({ status: 202, json: action });
  });

  const dialog = page.getByRole('dialog', { name: 'Review hours in PowerOffice' });
  const prepare = dialog.getByRole('button', { name: 'Get PowerOffice preview' });
  const reopen = () => page.goto('/time?powerOffice=' + id);
  await reopen();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(page).toHaveURL(/\/time$/);
  await expect.poll(() => cancellations).toBe(1);
  expect(preparations).toHaveLength(0);
  expect(commands).toHaveLength(0);

  await reopen();
  await expect(dialog.getByText(/Example AS.*0.75.*#7123/)).toBeVisible();
  await dialog.getByRole('combobox', { name: /PowerOffice activity/ }).selectOption('12');
  await dialog.getByRole('textbox', { name: /Invoice comment/ }).fill('Public');
  await dialog.getByRole('textbox', { name: /Internal comment/ }).fill('Private');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Keep editing' }).click();
  await expect(dialog.getByRole('textbox', { name: /Internal comment/ })).toHaveValue('Private');
  expect(cancellations).toBe(1);
  await expect(prepare).toBeDisabled();
  const search = dialog.getByRole('textbox', { name: /Find a PowerOffice project/ });
  await search.fill('Service');
  await expect(search).toHaveValue('Service');
  await expect(search).toBeFocused();
  await expect(dialog.getByRole('textbox', { name: /Internal comment/ })).toHaveValue('Private');
  expect((await search.boundingBox())!.width).toBeGreaterThanOrEqual(160);
  await dialog.getByRole('button', { name: 'Search', exact: true }).click();
  await dialog.getByRole('combobox', { name: 'Select project' }).selectOption('94');
  await prepare.click();
  await expect(dialog.getByText(preview, { exact: true })).toBeVisible();
  expect(preparations).toEqual([{ activityId: 12, projectId: 94, comment: 'Public', internalComment: 'Private' }]);
  expect(commands).toHaveLength(0);
  const confirm = dialog.getByRole('button', { name: 'Confirm and send to PowerOffice' });
  await expect(confirm).toBeEnabled();
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await confirm.click();
  await expect(dialog.getByText('Hours registered in PowerOffice.')).toBeVisible();
  expect(commands).toHaveLength(1);
  expect(commands[0]).toMatchObject(request);
  expect(JSON.stringify(commands[0])).not.toMatch(/Private|Public/);
});
