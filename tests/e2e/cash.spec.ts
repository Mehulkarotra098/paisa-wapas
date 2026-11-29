import { expect, test } from '@playwright/test';
import { api, freshStage, seeMoney, shot, open } from './fixtures';

/** BakiPay two-sided cash confirmation: cashier counter, reminders, keyboard path, and a cookieless phone scan. */
test.describe('BakiPay cash confirmation', () => {
  test('CASH-01 the cashier finds the customer\'s existing report for the same handover and confirms it; the customer is told', async ({ page, context }, info) => {
    const { run, ref } = await freshStage(context);
    await api(context, 'POST', `/runs/${run('bakipay')}/bakipay/cash-reports`, { checkoutRef: ref('sunita'), amountPaise: 50000, handoverAt: '2026-11-24T18:40', idempotencyKey: 'e2e-cash-sunita-01' });
    await open(page, `/bakipay/cashier?run=${run('bakipay')}`);
    await expect(page.getByRole('heading', { name: 'Cash counter' })).toBeVisible();
    await page.getByLabel('Customer', { exact: true }).selectOption('sunita');
    await page.getByLabel('Cash handed over (₹)').fill('500');
    await page.getByRole('radio', { name: /Earlier/ }).check();
    await page.getByLabel('Date and time (IST)').fill('2026-11-24T19:00');
    await page.getByRole('button', { name: 'Review' }).click();
    await expect(page.getByRole('heading', { name: 'Sunita already reported this cash' })).toBeVisible();
    await shot(page, info, 'bk-cashier-match', true);
    await page.getByRole('button', { name: 'Confirm cash received · ₹500' }).first().click();
    await expect(page.getByText('Nothing is waiting.')).toBeVisible();

    const customer = await context.newPage();
    await open(customer, `/bakipay/checkout/${ref('sunita')}`);
    await expect(customer.getByRole('heading', { name: '₹500 cash confirmed' })).toBeVisible();
    await expect(customer.getByText('Raju (cashier) confirmed ₹500 cash')).toBeVisible();
    await seeMoney(customer, '₹650');
  });

  test('CASH-02 a cashier entry waits for the owner; reminders arrive at 30 min and 2 h, once each, and stop after confirmation', async ({ page, context }, info) => {
    const { run, ref } = await freshStage(context);
    await open(page, `/bakipay/cashier?run=${run('bakipay')}`);
    await page.getByLabel('Customer', { exact: true }).selectOption('ramesh');
    await page.getByLabel('Cash handed over (₹)').fill('300');
    await page.getByRole('button', { name: 'Review' }).click();
    await expect(page.getByText("Today's bill").first()).toBeVisible();
    await page.getByRole('button', { name: 'Record ₹300 cash for Ramesh' }).click();
    await expect(page.getByText(/Recorded · PW-CASH-001 · waiting for the owner to confirm/)).toBeVisible();
    await expect(page.getByText('You recorded this. The owner confirms it.')).toBeVisible();

    const customer = await context.newPage();
    await open(customer, `/bakipay/checkout/${ref('ramesh')}`);
    await expect(customer.getByText('Raju (cashier) recorded ₹300 cash for you')).toBeVisible();
    await expect(customer.locator('.cash-card').first()).toContainText('Raju (cashier)');

    const merchant = await context.newPage();
    await open(merchant, `/bakipay/merchant?run=${run('bakipay')}`);
    await expect(merchant.getByRole('heading', { name: 'Cash recorded for Ramesh' })).toBeVisible();
    await expect(merchant.locator('.cash-card').first()).toContainText(/First reminder .* IST/);
    await api(context, 'POST', `/demo/runs/${run('bakipay')}/inject`, { action: 'cash-clock-31m' });
    await expect(merchant.getByText(/Reminder 1: Ramesh's ₹300 cash is waiting for your confirmation/)).toBeVisible();
    await api(context, 'POST', `/demo/runs/${run('bakipay')}/inject`, { action: 'cash-clock-2h' });
    await expect(merchant.getByText(/Reminder 2: Ramesh's ₹300 cash/)).toBeVisible();
    await merchant.reload();
    await expect(merchant.getByText(/Reminder 1: Ramesh's/)).toHaveCount(1);
    await expect(merchant.getByText(/Reminder 2: Ramesh's/)).toHaveCount(1);
    await expect(merchant.locator('.cash-card').first()).toContainText(/2 reminders sent · next .* IST/);
    await shot(merchant, info, 'bk-merchant-reminders', true);
    await merchant.getByRole('button', { name: 'Confirm cash received · ₹300' }).click();
    await expect(merchant.getByText('Nothing to review right now.')).toBeVisible();
    await api(context, 'POST', `/demo/runs/${run('bakipay')}/inject`, { action: 'cash-clock-1d' });
    await merchant.reload();
    await expect(merchant.getByText(/Reminder 3: Ramesh's/)).toHaveCount(0);
    await expect(customer.getByRole('heading', { name: '₹300 cash confirmed' })).toBeVisible();
  });

  test('CASH-03 keyboard only: report cash and send it without a mouse', async ({ page, context }, info) => {
    test.skip(info.project.name === 'phone', 'keyboard path runs on desktop');
    const { ref } = await freshStage(context);
    await open(page, `/bakipay/checkout/${ref('sunita')}`);
    await expect(page.getByRole('heading', { name: 'Your bill' })).toBeFocused();
    const cashBtn = page.getByRole('button', { name: 'I paid cash' });
    for (let i = 0; i < 40 && !(await cashBtn.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab');
    await expect(cashBtn).toBeFocused();
    await page.keyboard.press('Enter');
    const amount = page.getByLabel('Cash handed over (₹)');
    for (let i = 0; i < 20 && !(await amount.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab');
    await expect(amount).toBeFocused();
    await page.keyboard.press('Control+A');
    await page.keyboard.type('200');
    const review = page.getByRole('button', { name: 'Review' });
    for (let i = 0; i < 12 && !(await review.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab');
    await expect(review).toBeFocused();
    await page.keyboard.press('Enter');
    const send = page.getByRole('button', { name: 'Report ₹200 cash to Sharma General Store' });
    await expect(send).toBeVisible();
    for (let i = 0; i < 12 && !(await send.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab');
    await expect(send).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('.cash-card').first()).toContainText('Cash reported · Awaiting merchant confirmation');
    await expect(page.locator('.cash-balance')).toContainText('₹200');
  });

  test('CASH-04 a fresh phone with no cookie opens the checkout link, confirms the bill is theirs, pays and gets the receipt', async ({ browser, context }, info) => {
    const { ref } = await freshStage(context);
    const phone = await browser.newContext({ viewport: info.project.use.viewport ?? undefined, isMobile: info.project.use.isMobile, hasTouch: info.project.use.hasTouch });
    const p = await phone.newPage();
    await open(p, `/bakipay/checkout/${ref('ramesh')}`);
    await expect(p.getByRole('heading', { name: "Who's paying?" })).toBeVisible();
    await expect(p.getByText('Your balance stays private')).toBeVisible();
    await expect(p.locator('main')).not.toContainText(/demo|synthetic|sample|simulated/i);
    await expect(p.getByText('₹940')).toHaveCount(0);
    await shot(p, info, 'bk-fresh-phone-gate');
    await p.getByRole('button', { name: 'This is my bill · continue as Ramesh' }).click();
    await expect(p.getByRole('heading', { name: 'Your bill' })).toBeVisible();
    await seeMoney(p, '₹940');
    await p.getByRole('button', { name: 'Pay ₹1,240' }).click();
    await expect(p.getByRole('heading', { name: '₹1,240 received' })).toBeVisible();
    await expect(p.getByText('PW-BK-001')).toBeVisible();
    await shot(p, info, 'bk-fresh-phone-receipt');
    await phone.close();
  });

  test('CASH-05 the merchant customer book: filter chips, search, account sheet with a shareable statement; phones stack, no sideways scroll', async ({ page, context }, info) => {
    const { run, ref } = await freshStage(context);
    void ref;
    await open(page, `/bakipay/merchant?run=${run('bakipay')}`);
    const book = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Customer book' }) });
    await expect(book.getByRole('button', { name: /^All 32$/ })).toBeVisible();
    await expect(book.getByText('Showing 32 ·')).toBeVisible();
    await book.getByRole('button', { name: /^Udhaar stopped 4$/ }).click();
    await expect(book.getByRole('button', { name: /^Udhaar stopped 4$/ })).toHaveAttribute('aria-pressed', 'true');
    await expect(book.locator('.book-row')).toHaveCount(4);
    await book.getByRole('button', { name: /^Cash awaiting confirmation 0$/ }).click();
    await expect(book.getByText('No customers match.')).toBeVisible();
    await book.getByRole('button', { name: /^All 32$/ }).click();
    await book.getByLabel('Search by name or last 4 digits of the phone').fill('sun');
    await expect(book.locator('.book-row')).toHaveCount(2);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await shot(page, info, 'bk-merchant-book', true);
    await book.getByRole('button', { name: "Open Sunita's account" }).click();
    const sheet = page.getByRole('dialog', { name: 'Sunita' });
    await expect(sheet).toBeVisible();
    await expect(sheet).toContainText('+91 XXXXX X0021');
    await expect(sheet.locator('.cash-balance')).toContainText('₹1,330');
    await sheet.getByRole('button', { name: 'Share statement' }).click();
    await expect(sheet.getByText(/Statement copied|Copy the statement below/)).toBeVisible();
    await shot(page, info, 'bk-merchant-customer-sheet');
  });

  test('CASH-06 with a cash report waiting, the customer sheet opens from the book at any size (tap the row, not just the name)', async ({ page, context }) => {
    const { run, ref } = await freshStage(context);
    const h = { 'x-pw-demo': '1' };
    const sent = await context.request.post(`/api/runs/${run('bakipay')}/bakipay/cash-reports`, { headers: h, data: { checkoutRef: ref('sunita'), amountPaise: 50000, handoverAt: '2026-11-24T18:40', idempotencyKey: 'cash06-sunita-000001' } });
    expect(sent.status()).toBe(201);
    await open(page, `/bakipay/merchant?run=${run('bakipay')}`);
    const book = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Customer book' }) });
    await book.getByLabel('Search by name or last 4 digits of the phone').fill('sunita');
    await expect(book.locator('.book-row')).toHaveCount(1);
    // tap the amount side of the row: the whole row opens the account
    const row = book.locator('.book-row').first();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await row.scrollIntoViewIfNeeded();
    const box = (await row.boundingBox())!;
    await page.mouse.click(box.x + box.width - 40, box.y + box.height / 2);
    const sheet = page.getByRole('dialog', { name: 'Sunita' });
    await expect(sheet).toBeVisible();
    await expect(sheet.locator('.cash-balance')).toContainText('₹500');
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(book.getByRole('button', { name: "Open Sunita's account" })).toBeFocused();
  });
});
