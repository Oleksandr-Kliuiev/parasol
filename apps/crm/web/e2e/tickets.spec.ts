import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  DEV_TECHNICIAN, ateraTicket, ateraTicketState, customerMessage, failAtera, hoursInAtera, linkedAteraCustomer, searchTickets, syncAtera, syncTicket,
  ticketActions, writeAsTechnician, type AteraTicket,
} from './atera';
import { api, signIn, toast } from './support';

// M39: the tickets of every customer, read from the Atera stand-in by the real worker jobs, and the changes asked of Atera through
// the one confirmation every vendor action uses. The worker sends an action within seconds (its loop runs every 5 s); the
// stand-in keeps what it got, so each test reads the ticket back from "Atera". The e2e database is shared, so every list is
// narrowed to this test's own marker first.

const SENT = 30_000;

/** Opens the ticket's panel from the Tickets page, narrowed to its title. */
async function openTicket(page: Page, ticket: AteraTicket) {
  await page.goto('/tickets');
  await searchTickets(page, ticket.TicketTitle);
  const name = `#${ticket.TicketID} ${ticket.TicketTitle}`;
  await page.getByRole('button', { name, exact: true }).click();
  const panel = page.getByRole('dialog', { name, exact: true });
  await expect(panel).toBeVisible();
  return panel;
}

test('time from a ticket survives Back, restores focus and checks an accepted request after a lost response', { tag: '@critical' }, async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, 'Crm.Admin');
  const customer = await linkedAteraCustomer(page, 'Tm');
  const ticket = await ateraTicket(page, customer, { TicketTitle: customer.marker + ' time recovery' });
  await customerMessage(page, ticket, 'Last customer message');
  await syncTicket(page, ticket, 1);
  await page.setViewportSize({ width: 390, height: 844 });
  const panel = await openTicket(page, ticket);
  await panel.getByRole('button', { name: 'Latest message' }).click();
  await expect(panel.getByText('Last customer message')).toBeInViewport();
  await panel.getByRole('button', { name: 'Go to answer box' }).click();
  await expect(panel.getByRole('textbox', { name: 'Reply' })).toBeFocused();
  const trigger = panel.getByRole('button', { name: 'Register hours' });
  await trigger.click();
  const form = page.getByRole('dialog', { name: 'Register hours', exact: true });
  await form.getByRole('textbox', { name: 'Hours' }).fill('45 min');
  await form.getByRole('textbox', { name: 'Description' }).fill(customer.marker);
  await page.goBack();
  await page.getByRole('button', { name: 'Keep editing' }).click();
  await expect(form.getByRole('textbox', { name: 'Description' })).toHaveValue(customer.marker);
  await expect(form.getByRole('textbox', { name: 'Hours' })).toHaveValue('45 min');
  await form.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Discard', exact: true }).click();
  await expect(trigger).toBeFocused();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await trigger.click();
  await form.getByRole('textbox', { name: 'Hours' }).fill('45 min');
  await form.getByRole('textbox', { name: 'Description' }).fill(customer.marker);
  let accepted = 0;
  await page.route('**/api/v1/time/entries', async route => {
    if (route.request().method() !== 'POST') return route.continue();
    const response = await route.fetch();
    expect(response.status()).toBe(201);
    accepted++;
    await route.abort();
  });
  const save = form.getByRole('button', { name: 'Register hours' });
  await save.click();
  await expect(form.getByText(/^Your previous hours were saved/)).toBeInViewport({ ratio: 1 });
  await expect(save).toBeDisabled();
  await page.reload();
  await trigger.click();
  await expect(form.getByText(/^Your previous hours were saved/)).toBeVisible();
  await expect(save).toBeDisabled();
  expect(accepted).toBe(1);
  const entries = await api.get<{ items: { hours: number; externalTicketId: number }[] }>(page,
    '/api/v1/time/entries?organizationId=' + customer.organizationId);
  expect(entries.items.filter(row => row.externalTicketId === ticket.TicketID)).toEqual([expect.objectContaining({ hours: 0.75 })]);

  // A genuinely separate job with identical details is still possible, but only after a deliberate choice.
  await page.unroute('**/api/v1/time/entries');
  await form.getByRole('button', { name: 'Register separate work' }).click();
  await form.getByRole('textbox', { name: 'Hours' }).fill('45 min');
  await form.getByRole('textbox', { name: 'Description' }).fill(customer.marker);
  await save.click();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect(trigger).toBeFocused();
  for (const key of ['Tab', 'Shift+Tab']) {
    await page.keyboard.press(key);
    await expect.poll(() => panel.evaluate(element => element.contains(document.activeElement))).toBe(true);
  }
  const after = await api.get<{ items: { hours: number; externalTicketId: number }[] }>(page,
    '/api/v1/time/entries?organizationId=' + customer.organizationId);
  expect(after.items.filter(row => row.externalTicketId === ticket.TicketID).map(row => row.hours)).toEqual([0.75, 0.75]);
});

/** The confirmation's follow-up: the badge and the outcome the worker reported. */
const followUp = (dialog: Locator) => dialog.getByRole('status');

/**
 * Focus is back in the ticket's panel: on the button that opened the confirmation, or — in browsers that do not focus a clicked
 * button (WebKit, Firefox on macOS) — on the panel's first change, as the panel falls back to it.
 */
const focusBackIn = (page: Page, panel: string) =>
  expect.poll(() => page.evaluate(() => document.activeElement?.closest('[role="dialog"]')?.getAttribute('aria-label') ?? null)).toBe(panel);

test('a technician answers a ticket and moves it on from its panel, and Atera gets both as their technician', { tag: '@critical' }, async ({ page }) => {
  test.setTimeout(300_000);
  await signIn(page, 'Crm.Admin');
  const customer = await linkedAteraCustomer(page, 'Tk');
  const ticket = await ateraTicket(page, customer, { TicketTitle: `${customer.marker} skriveren svarer ikke` });
  await customerMessage(page, ticket, `${customer.marker}: skriveren står fortsatt stille.`);
  await syncTicket(page, ticket, 1);
  await writeAsTechnician(page);

  const panel = await openTicket(page, ticket);
  await expect(panel.getByText(customer.name, { exact: true })).toBeVisible();
  const conversation = panel.getByRole('region', { name: 'Conversation', exact: true });
  await expect(conversation.getByText(`${customer.marker}: skriveren står fortsatt stille.`, { exact: true })).toBeVisible();

  // A reply: what the customer sees and under whose name is said before anything is sent.
  const text = `Vi ser på det nå (${customer.marker}).`;
  await panel.getByRole('textbox', { name: 'Reply', exact: true }).fill(text);
  await panel.getByRole('button', { name: 'Send the reply', exact: true }).click();
  const reply = page.getByRole('dialog', { name: `Reply in #${ticket.TicketID}`, exact: true });
  await expect(reply.getByText('Atera shows it as written by Dev Admin.', { exact: true })).toBeVisible();
  await expect(reply.getByText(text, { exact: true })).toBeVisible();
  await reply.getByRole('button', { name: 'Send the reply', exact: true }).click();
  await expect(followUp(reply)).toContainText('Done', { timeout: SENT });
  await reply.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(panel.getByRole('textbox', { name: 'Reply', exact: true })).toHaveValue('');

  // The status, through the same confirmation; the ticket is read back into the CRM once Atera has it.
  await panel.getByRole('group', { name: 'Change the ticket', exact: true }).getByRole('button', { name: 'Status', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Pending', exact: true }).click();
  const status = page.getByRole('dialog', { name: `Set #${ticket.TicketID} to Pending`, exact: true });
  await status.getByRole('button', { name: 'Set to Pending', exact: true }).click();
  await expect(followUp(status)).toContainText('Done', { timeout: SENT });
  await status.getByRole('button', { name: 'Close', exact: true }).click();

  const atera = await ateraTicketState(page, ticket);
  expect(atera.TicketStatus).toBe('Pending');
  expect(atera.Comments.filter((comment) => comment.CommentText === text)).toEqual([
    expect.objectContaining({ IsInternal: false, TechnicianContactID: DEV_TECHNICIAN }),
  ]);
  // The panel lists what was asked of Atera for this ticket, newest first, and shows the conversation with the reply.
  const actions = panel.getByRole('region', { name: 'Actions on this ticket', exact: true });
  await expect(actions.getByRole('listitem')).toHaveCount(2);
  await expect(actions.getByRole('listitem').first()).toContainText('Change status');
  await expect(conversation.getByText(text, { exact: true })).toBeVisible({ timeout: SENT });
});

test('a reply without a clear answer is never sent again: its confirmation asks what was found, and so do the ticket row and the notice', { tag: '@critical' }, async ({ page }) => {
  test.setTimeout(420_000);
  await signIn(page, 'Crm.Admin');
  const customer = await linkedAteraCustomer(page, 'Tu');
  const ticket = await ateraTicket(page, customer, { TicketTitle: `${customer.marker} e-post kommer ikke fram` });
  await syncTicket(page, ticket, 0);
  await writeAsTechnician(page);

  // Atera takes a reply but the answer is lost: Parasoll cannot know whether it arrived.
  const replyLost = async (text: string) => {
    await failAtera(page, 'POST', `/api/v3/tickets/${ticket.TicketID}/comments`, 503, 1);
    const panel = await openTicket(page, ticket);
    await panel.getByRole('textbox', { name: 'Reply', exact: true }).fill(text);
    await panel.getByRole('button', { name: 'Send the reply', exact: true }).click();
    const reply = page.getByRole('dialog', { name: `Reply in #${ticket.TicketID}`, exact: true });
    await reply.getByRole('button', { name: 'Send the reply', exact: true }).click();
    await expect(followUp(reply)).toContainText('Check needed', { timeout: SENT });
    await expect(reply.getByText(/^Atera gave no clear answer, so nothing is sent again\. Check in Atera whether it happened/)).toBeVisible();
    await expect(reply.getByRole('link', { name: 'Check in Atera' })).toHaveAttribute('href', new RegExp(`/${ticket.TicketID}$`));
    return { panel, reply };
  };

  // The first time the person checks at once, in the confirmation itself.
  const first = await replyLost(`Sjekker e-posten (${customer.marker}).`);
  await first.reply.getByRole('radio', { name: 'It happened in Atera', exact: true }).check();
  await first.reply.getByRole('textbox', { name: 'What you checked' }).fill('The reply is in the ticket in Atera.');
  await first.reply.getByRole('button', { name: 'Save what you found', exact: true }).click();
  await expect(followUp(first.reply)).toContainText('Checked: it happened.');
  // Escape reaches the panel once the confirmation has gone and focus is back on its launcher.
  await first.reply.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(first.reply).toHaveCount(0);
  await focusBackIn(page, `#${ticket.TicketID} ${ticket.TicketTitle}`);
  await page.keyboard.press('Escape');
  await expect(first.panel).toHaveCount(0);

  // The second time they leave it: the ticket's row says a check is needed, and they get a notice.
  const second = await replyLost(`Ser på det i morgen (${customer.marker}).`);
  await expect(second.reply.getByRole('radiogroup', { name: /Did it happen\?/ })).toBeVisible();
  await second.reply.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(second.reply).toHaveCount(0);
  await focusBackIn(page, `#${ticket.TicketID} ${ticket.TicketTitle}`);
  await page.keyboard.press('Escape');
  await expect(second.panel).toHaveCount(0);
  const row = page.getByRole('button', { name: `#${ticket.TicketID} ${ticket.TicketTitle}`, exact: true }).locator('xpath=ancestor::li[1]');
  await expect(row.getByText('Check needed', { exact: true })).toBeVisible();
  expect((await ateraTicketState(page, ticket)).Comments).toEqual([]);

  // The notice comes after a two-minute pause (the first reply, checked at once, gets none) and opens the ticket with the action's
  // card, where the verdict is recorded.
  const notice = `Open: Atera gave no clear answer to “Reply to the customer” on ticket #${ticket.TicketID} (${customer.name}). Check there and record what you found.`;
  await expect.poll(async () => {
    await page.goto('/notifications');
    await page.waitForLoadState('networkidle');
    return page.getByRole('link', { name: notice, exact: true }).count();
  }, { timeout: 200_000, intervals: [5_000, 10_000] }).toBe(1);
  await page.getByRole('link', { name: notice, exact: true }).click();
  await expect(page).toHaveURL(/\/tickets\?ticket=[0-9a-f-]{36}&action=[0-9a-f-]{36}$/);
  const title = `Reply to the customer · #${ticket.TicketID} ${ticket.TicketTitle}`;
  const card = page.getByRole('dialog', { name: title, exact: true });
  await expect(card.getByRole('link', { name: 'Check in Atera' })).toHaveAttribute('href', new RegExp(`/${ticket.TicketID}$`));
  // The card lies over its own ticket: no way to it is offered.
  await expect(card.getByRole('link', { name: 'Open the ticket' })).toHaveCount(0);
  await card.getByRole('radio', { name: 'It did not happen in Atera', exact: true }).check();
  await card.getByRole('textbox', { name: 'What you checked' }).fill('No reply in the ticket in Atera at 10:05.');
  await card.getByRole('button', { name: 'Save what you found', exact: true }).click();
  await expect(card.getByRole('status')).toContainText('Failed');
  await card.getByRole('button', { name: 'Close', exact: true }).first().click();
  await expect(card).toHaveCount(0);
  await expect(page).toHaveURL(/\/tickets\?ticket=[0-9a-f-]{36}$/);
  const panel = page.getByRole('dialog', { name: `#${ticket.TicketID} ${ticket.TicketTitle}`, exact: true });
  await expect(panel).toBeVisible();

  const settled = await ticketActions(page, ticket);
  expect(settled.map(({ status, outcomeCode, closeReason }) => ({ status, outcomeCode, closeReason }))).toEqual([
    { status: 'Failed', outcomeCode: 'VND_SETTLED_NOT_DONE', closeReason: 'No reply in the ticket in Atera at 10:05.' },
    { status: 'Succeeded', outcomeCode: 'VND_SETTLED_DONE', closeReason: 'The reply is in the ticket in Atera.' },
  ]);
  // Nothing was sent again meanwhile, and the row no longer asks for a check.
  expect((await ateraTicketState(page, ticket)).Comments).toEqual([]);
  await panel.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(panel).toHaveCount(0);
  await searchTickets(page, ticket.TicketTitle);
  await expect(row).toBeVisible();
  await expect(row.getByText('Check needed', { exact: true })).toHaveCount(0);
});

test('own hours are recorded on the ticket in Atera from the time form, and the work-hours import never counts them twice', { tag: '@critical' }, async ({ page }) => {
  test.setTimeout(300_000);
  await signIn(page, 'Crm.Admin');
  const customer = await linkedAteraCustomer(page, 'Th');
  const ticket = await ateraTicket(page, customer, { TicketTitle: `${customer.marker} ny bærbar` });
  await syncTicket(page, ticket, 0);
  await writeAsTechnician(page);

  await page.goto('/time');
  await page.getByRole('button', { name: 'Register hours', exact: true }).first().click();
  const form = page.getByRole('dialog', { name: 'Register hours', exact: true });
  await form.getByRole('combobox', { name: 'Organization' }).pressSequentially(customer.marker);
  await page.getByRole('option', { name: customer.name }).click();
  await form.getByRole('textbox', { name: 'Hours' }).fill('1,5');
  await form.getByRole('combobox', { name: 'Work type' }).fill('Remote');
  await form.getByRole('textbox', { name: 'Description' }).fill(`Satte opp bærbar (${customer.marker})`);
  await form.getByRole('textbox', { name: 'Ticket' }).fill(String(ticket.TicketID));
  // The number is checked against the customer's saved tickets before anything is saved.
  await expect(form.getByText(`#${ticket.TicketID} ${ticket.TicketTitle} · Open`, { exact: true })).toBeVisible();
  await form.getByRole('checkbox', { name: 'Also record in Atera' }).check();
  await form.getByRole('button', { name: 'Register hours', exact: true }).click();
  await expect(toast(page, 'Hours registered')).toBeVisible();

  // The same dialog goes on into the confirmation of what Atera gets.
  const record = page.getByRole('dialog', { name: `Record on #${ticket.TicketID} in Atera`, exact: true });
  await expect(record.getByText('The hours are saved in Parasoll. Atera gets them when you confirm, now or later from My timesheet; do not also add them in Atera by hand, or they are counted twice.', { exact: true })).toBeVisible();
  await expect(record.getByText(new RegExp(`^1\\.5 h are recorded on #${ticket.TicketID} in Atera, \\d\\d\\.\\d\\d\\.\\d{4} \\d\\d:\\d\\d–\\d\\d:\\d\\d\\.$`))).toBeVisible();
  // The form takes no start time: the confirmation says where the hours start in Atera.
  await expect(record.getByText('The entry has no start time, so the hours start at 08:00 on its date.', { exact: true })).toBeVisible();
  await expect(record.getByText('The work-hours import recognises them, so they are never counted twice.', { exact: true })).toBeVisible();
  await record.getByRole('button', { name: 'Record in Atera', exact: true }).click();
  await expect(followUp(record)).toContainText('Done', { timeout: SENT });
  await record.getByRole('button', { name: 'Close', exact: true }).click();

  const recorded = (await ateraTicketState(page, ticket)).WorkHours;
  expect(recorded).toEqual([expect.objectContaining({ TechnicianContactID: DEV_TECHNICIAN, TimeSpentInMinutes: 90, Billable: true,
    Description: expect.stringMatching(/\[CRM-TE:[0-9a-f-]{36}\]$/) })]);

  // Someone also records half an hour in Atera itself; the import takes that row and leaves the CRM's own alone.
  await hoursInAtera(page, ticket, { minutes: 30, technician: 4001, comment: `Ringte kunden (${customer.marker})` });
  type Entry = { source: string; hours: number; externalTicketId: number | null };
  const entries = async () => (await api.get<{ items: Entry[] }>(page,
    `/api/v1/time/entries?organizationId=${customer.organizationId}&limit=100`)).items.filter((entry) => entry.externalTicketId === ticket.TicketID);
  await syncAtera(page, ['atera-work-hours'], async () => (await entries()).some((entry) => entry.source === 'Atera'), 'the hours recorded in Atera itself');
  expect((await entries()).map((entry) => `${entry.source} ${entry.hours}`).sort()).toEqual(['Atera 0.5', 'Crm 1.5']);
});

test('hours registered from a ticket panel without Atera are recorded there later from My timesheet', { tag: '@critical' }, async ({ page }) => {
  test.setTimeout(300_000);
  await signIn(page, 'Crm.Admin');
  const customer = await linkedAteraCustomer(page, 'Tl');
  const ticket = await ateraTicket(page, customer, { TicketTitle: `${customer.marker} skjermen flimrer` });
  await syncTicket(page, ticket, 0);
  await writeAsTechnician(page);

  // From the ticket's panel the form knows the customer and the number, and names the ticket it found; Atera is left for later.
  const panel = await openTicket(page, ticket);
  await panel.getByRole('button', { name: 'Register hours', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Register hours', exact: true });
  await expect(form.getByRole('combobox', { name: 'Organization' })).toHaveValue(customer.name);
  await expect(form.getByRole('textbox', { name: 'Ticket' })).toHaveValue(String(ticket.TicketID));
  await expect(form.getByText(`#${ticket.TicketID} ${ticket.TicketTitle} · Open`, { exact: true })).toBeVisible();
  await expect(form.getByRole('checkbox', { name: 'Also record in Atera' })).toBeVisible();
  await form.getByRole('textbox', { name: 'Hours' }).fill('0,5');
  await form.getByRole('textbox', { name: 'Description' }).fill(`Byttet skjermkabel (${customer.marker})`);
  await form.getByRole('button', { name: 'Register hours', exact: true }).click();
  await expect(toast(page, 'Hours registered')).toBeVisible();
  await expect(form).toHaveCount(0);
  expect((await ateraTicketState(page, ticket)).WorkHours).toEqual([]);

  // My timesheet: the entry's menu records it in Atera, through the same confirmation.
  await page.goto('/time');
  const more = page.getByRole('button', { name: new RegExp(`^More for 0\\.5 h for ${customer.name},`) });
  await more.click();
  await page.getByRole('menuitem', { name: 'Record in Atera', exact: true }).click();
  const record = page.getByRole('dialog', { name: `Record on #${ticket.TicketID} in Atera`, exact: true });
  await expect(record.getByText('Atera gets these hours only when you confirm; do not also add them in Atera by hand, or they are counted twice.', { exact: true })).toBeVisible();
  await expect(record.getByText(new RegExp(`^0\\.5 h are recorded on #${ticket.TicketID} in Atera, `))).toBeVisible();
  await record.getByRole('button', { name: 'Record in Atera', exact: true }).click();
  await expect(followUp(record)).toContainText('Done', { timeout: SENT });
  await record.getByRole('button', { name: 'Close', exact: true }).click();
  // The row says the hours are in Atera and offers them no more.
  const item = page.getByText(`Byttet skjermkabel (${customer.marker})`, { exact: true }).locator('xpath=ancestor::li[1]');
  await expect(item.getByText('In Atera', { exact: true })).toBeVisible();
  await expect(more).toHaveCount(0);
  expect((await ateraTicketState(page, ticket)).WorkHours).toEqual([expect.objectContaining({
    TechnicianContactID: DEV_TECHNICIAN, TimeSpentInMinutes: 30, Description: expect.stringMatching(/\[CRM-TE:[0-9a-f-]{36}\]$/),
  })]);

  // A number Parasoll does not know for the customer is named, and Atera is not offered for it.
  await page.getByRole('button', { name: 'Register hours', exact: true }).first().click();
  const other = page.getByRole('dialog', { name: 'Register hours', exact: true });
  await other.getByRole('combobox', { name: 'Organization' }).pressSequentially(customer.marker);
  await page.getByRole('option', { name: customer.name }).click();
  await other.getByRole('textbox', { name: 'Ticket' }).fill('999999999');
  await expect(other.getByText(`No ticket #999999999 for ${customer.name} in Parasoll`, { exact: true })).toBeVisible();
  await expect(other.getByRole('checkbox', { name: 'Also record in Atera' })).toHaveCount(0);
  await other.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(other).toHaveCount(0);
});

test('the queue finds a ticket by its contact, narrows to one customer and puts the most recently active first', { tag: '@critical' }, async ({ page }) => {
  test.setTimeout(300_000);
  await signIn(page, 'Crm.Admin');
  const customer = await linkedAteraCustomer(page, 'Tq');
  const m = customer.marker;
  const older = await ateraTicket(page, customer, {
    TicketTitle: `${m} skriveren står`, EndUserFirstName: 'Solveig', EndUserLastName: `Kontakt${m}`, EndUserEmail: `solveig.${m.toLowerCase()}@kunde.example`,
  });
  const newer = await ateraTicket(page, customer, { TicketTitle: `${m} ny bærbar` });
  // The customer writes on the older ticket afterwards: it is the most recently active now.
  await customerMessage(page, older, `${m}: skriveren står fortsatt.`);
  await syncTicket(page, older, 1);
  await syncTicket(page, newer, 0);

  // One customer's tickets, through the filter and the address.
  await page.goto('/tickets');
  await page.getByRole('combobox', { name: 'Customer' }).pressSequentially(m);
  await page.getByRole('option', { name: customer.name }).click();
  await expect(page).toHaveURL(new RegExp(`[?&]customer=${customer.organizationId}`));
  await expect(page.getByText('2 open tickets', { exact: true })).toBeVisible();
  const list = page.getByRole('region', { name: 'Tickets', exact: true }).getByRole('list');
  await expect(list.getByRole('button', { name: /^#\d+ / })).toHaveText([`#${older.TicketID} ${older.TicketTitle}`, `#${newer.TicketID} ${newer.TicketTitle}`]);

  // The contact as Atera names them finds their ticket, also without the customer.
  await page.goto('/tickets');
  await searchTickets(page, `Kontakt${m}`);
  await expect(list.getByRole('button', { name: /^#\d+ / })).toHaveText([`#${older.TicketID} ${older.TicketTitle}`]);
  // Until the e-mail is answered, the list still shows the answer to the name: wait for that very search.
  await searchTickets(page, `solveig.${m.toLowerCase()}@`);
  await expect(list.getByRole('button', { name: /^#\d+ / })).toHaveText([`#${older.TicketID} ${older.TicketTitle}`]);
});

