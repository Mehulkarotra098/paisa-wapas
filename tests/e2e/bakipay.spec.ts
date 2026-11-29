import { expect, test } from '@playwright/test';
import { api, freshStage, seeMoney, shot, open } from './fixtures';

test.describe('BakiPay', () => {
  test('BK-01 Ramesh pays ₹1,240 (₹300 today + ₹940 old) in one tap after seeing the split; customer and merchant share the receipt', async ({ page, context }, info) => {
    await open(page, '/demo');
    await page.getByRole('button', { name: 'Start presenter session' }).click();
    await page.getByRole('button', { name: 'Start the demo' }).click();
    await expect(page.getByText('Fresh scenes are ready.')).toBeVisible();
    await shot(page, info, 'console', true);
    await page.getByRole('button', { name: 'Start timer' }).first().click();
    await page.getByRole('link', { name: 'Simulate scan' }).click();
    await expect(page.getByRole('heading', { name: 'Your bill' })).toBeFocused();
    await seeMoney(page, '₹300');
    await seeMoney(page, '₹940');
    await page.getByRole('button', { name: 'Show old dues items' }).click();
    await expect(page.getByRole('cell', { name: 'Atta' })).toBeVisible();
    await expect(page.getByText('Ramesh ji, you always clear in full. Pay ₹1,240 together?')).toBeVisible();
    await expect(page.getByText('₹300 today + ₹940 old dues → Sharma General Store')).toBeVisible();
    await shot(page, info, 'bk-checkout');
    await page.getByRole('button', { name: 'Pay ₹1,240' }).click();
    await expect(page.getByRole('heading', { name: '₹1,240 received' })).toBeFocused();
    await expect(page.getByText('PW-BK-001')).toBeVisible();
    const receipt = page.locator('.receipt');
    await expect(receipt).toContainText('Atta');
    await expect(receipt.locator('dl.kv').filter({ hasText: 'Baki now' })).toContainText('₹0');
    await expect(page.getByText('Soundbox: "₹1,240 received."')).toBeVisible();
    await shot(page, info, 'bk-receipt', true);

    const stage = await api(context, 'GET', '/demo/stage');
    const bakiRun = stage.scenes.find((s: { scene: string }) => s.scene === 'bakipay').run.id;
    const merchant = await context.newPage();
    await open(merchant, `/bakipay/merchant?run=${bakiRun}`);
    await expect(merchant.getByRole('list', { name: 'Latest receipts' })).toContainText('PW-BK-001');
    await expect(merchant.getByRole('list', { name: 'Latest receipts' })).toContainText('₹1,240');
    const pending = merchant.getByRole('list', { name: 'Customer book' });
    await expect(pending).toContainText('Pays in full');
    await expect(pending).toContainText('Pays in parts');
    await expect(pending).toContainText('Stop credit');
    await expect(merchant.getByText(/Settlements above ₹2,000 need the merchant's one-tap approval/)).toBeVisible();
    await shot(merchant, info, 'bk-merchant-after-ramesh', true);

    const m = await api(context, 'GET', `/runs/${bakiRun}/bakipay/merchant`);
    expect(m.summary.collectedTodayPaise).toBe(124000);
    const results = await api(context, 'GET', '/demo/results');
    expect(results.beats.find((b: { beat: string }) => b.beat === 'bakipay-normal').prototype.count).toBe(1);
  });

  test('BK-02 "Pay ₹300 only": ₹300 paid, ₹940 old dues kept', async ({ page, context }) => {
    const { ref } = await freshStage(context);
    await open(page, `/bakipay/checkout/${ref('ramesh')}`);
    await page.getByRole('button', { name: 'Pay ₹300 only' }).click();
    await expect(page.getByRole('heading', { name: '₹300 received' })).toBeVisible();
    await expect(page.locator('.receipt dl.kv').filter({ hasText: 'Baki now' })).toContainText('₹940');
  });

  test('BK-03/04 Sunita: "I paid cash" (Tue 6:40 pm) → shop notified → "Confirm cash received" → ₹1,150 → ₹650 → ₹500 = ₹180 + ₹320 → ₹330', async ({ page, context }, info) => {
    const { run, ref } = await freshStage(context);
    // Ramesh first, so the merchant totals match the morning scene
    const q = await api(context, 'POST', `/runs/${run('bakipay')}/bakipay/quotes`, { checkoutRef: ref('ramesh'), choice: 'FULL' });
    await api(context, 'POST', `/runs/${run('bakipay')}/bakipay/payments/confirm`, { quoteId: q.quote.id, quoteVersion: q.quote.quoteVersion, idempotencyKey: 'e2e-ramesh-full-0001', confirmation: 'approve' });

    const merchant = await context.newPage();
    await open(merchant, `/bakipay/merchant?run=${run('bakipay')}`);
    await expect(merchant.getByText('Nothing to review right now.')).toBeVisible();

    await open(page, `/bakipay/checkout/${ref('sunita')}`);
    await seeMoney(page, '₹1,150');
    await expect(page.getByText('₹500 now, the rest later?')).toBeVisible();
    await page.getByRole('button', { name: 'I paid cash' }).click();
    await expect(page.getByRole('heading', { name: 'Report a cash payment' })).toBeVisible();
    await expect(page.getByLabel('Cash handed over (₹)')).toHaveValue('500');
    await page.getByRole('radio', { name: /Earlier/ }).check();
    await page.getByRole('button', { name: 'Tue 24 Nov, 6:40 pm' }).click();
    await expect(page.getByLabel('Date and time (IST)')).toHaveValue('2026-11-24T18:40');
    await page.getByRole('button', { name: 'Review' }).click();
    await expect(page.getByRole('heading', { name: 'Check before you send' })).toBeVisible();
    await expect(page.getByText('Tue, 24 Nov 2026, 6:40 pm IST')).toBeVisible();
    await expect(page.getByText('Sunita (you)')).toBeVisible();
    await shot(page, info, 'bk-cash-review', true);
    await page.getByRole('button', { name: 'Report ₹500 cash to Sharma General Store' }).click();

    const card = page.locator('.cash-card').first();
    await expect(card).toContainText('Cash reported · Awaiting merchant confirmation');
    await expect(card).toContainText('Awaiting merchant confirmation');
    await expect(card).toContainText('PW-CASH-001');
    await expect(card).toContainText('Tue, 24 Nov 2026, 6:40 pm IST');
    await expect(card).toContainText(/(Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d+ [A-Z][a-z]{2} \d{4}, .* IST · Sunita \(you\)/);
    const bal = page.locator('.cash-balance');
    await expect(bal).toContainText('Due now');
    await expect(bal).toContainText('₹1,330');
    await expect(bal).toContainText('Cash awaiting confirmation');
    await expect(bal).toContainText('₹500');
    await expect(page.getByRole('button', { name: 'Pay ₹180' })).toBeVisible();
    await shot(page, info, 'bk-cash-reported', true);

    // the shop hears about it at once
    await expect(merchant.locator('.cash-new')).toContainText('New cash report · Sunita · ₹500 · handed over Tue, 24 Nov 2026, 6:40 pm IST');
    await expect(merchant.getByRole('heading', { name: 'Cash reported by Sunita' })).toBeVisible();
    await expect(merchant.locator('.cash-card').first()).toContainText('Awaiting your confirmation');
    await shot(merchant, info, 'bk-merchant-cash-queue', true);
    await merchant.getByRole('button', { name: 'Confirm cash received · ₹500' }).click();
    await expect(merchant.getByText('Nothing to review right now.')).toBeVisible();

    await expect(page.getByRole('heading', { name: '₹500 cash confirmed' })).toBeVisible();
    await expect(page.locator('.cash-card').first()).toContainText('PW-CASH-001');
    await expect(page.locator('s.money')).toHaveText('₹1,150');
    await seeMoney(page, '₹650');
    await expect(page.getByText('₹650 + ₹180 = ₹830, or ₹500 now?')).toBeVisible();
    await expect(page.getByText('₹180 today + ₹320 old dues → Sharma General Store')).toBeVisible();
    await page.getByRole('button', { name: 'Pay ₹500' }).click();
    await expect(page.getByRole('heading', { name: '₹500 received' })).toBeVisible();
    await expect(page.locator('.receipt dl.kv').filter({ hasText: 'Baki now' })).toContainText('₹330');

    await expect(merchant.locator('.kpi').filter({ hasText: 'Collected today' })).toContainText('₹1,740');
    await expect(merchant.locator('.kpi').filter({ hasText: 'Old dues recovered' })).toContainText('₹1,260');
    await expect(merchant.locator('.kpi').filter({ hasText: "Today's purchases paid" })).toContainText('₹480');
    await expect(merchant.locator('.kpi').filter({ hasText: 'Cash confirmed' })).toContainText('₹500');
    await shot(merchant, info, 'bk-merchant-final', true);
  });

  test('BK-03b "Dispute payment" needs a reason, keeps ₹1,150 and stays in the queue; a final decline tells the customer why', async ({ page, context }, info) => {
    const { run, ref } = await freshStage(context);
    await api(context, 'POST', `/runs/${run('bakipay')}/bakipay/cash-reports`, { checkoutRef: ref('sunita'), amountPaise: 50000, handoverAt: '2026-11-24T18:40', idempotencyKey: 'e2e-sunita-cash-0001' });
    const merchant = await context.newPage();
    await open(merchant, `/bakipay/merchant?run=${run('bakipay')}`);
    await merchant.getByRole('button', { name: 'Dispute payment' }).click();
    await merchant.getByRole('button', { name: 'Dispute payment' }).last().click();
    await expect(merchant.getByText('Add a short reason so the customer knows what to do next.')).toBeVisible();
    await merchant.getByLabel('Reason (the customer sees this)').fill("No cash entry in Tuesday's book");
    await merchant.getByRole('button', { name: 'Dispute payment' }).last().click();
    const q = merchant.locator('.cash-card').first();
    await expect(q).toContainText('Disputed · to resolve');
    await expect(q).toContainText("No cash entry in Tuesday's book");
    await shot(merchant, info, 'bk-merchant-cash-disputed', true);

    await open(page, `/bakipay/checkout/${ref('sunita')}`);
    await expect(page.getByRole('heading', { name: 'The shop disputed this cash payment' })).toBeVisible();
    await expect(page.locator('.cash-card').first()).toContainText('Disputed by the shop');
    await expect(page.getByText(/disputed ₹500 cash/)).toBeVisible();
    await seeMoney(page, '₹1,150');

    await merchant.getByRole('button', { name: 'Decline finally' }).click();
    await merchant.getByLabel('Reason (the customer sees this)').fill('Checked the till again: not received');
    await merchant.getByRole('button', { name: 'Decline finally' }).last().click();
    await expect(page.getByRole('heading', { name: "The shop couldn't confirm this cash payment" })).toBeVisible();
    await expect(page.getByText('Checked the till again: not received')).toBeVisible();
    await seeMoney(page, '₹1,150');
    await expect(page.locator('.cash-balance')).not.toContainText('Cash awaiting confirmation');
  });

  test('BK-05 ₹2,001 waits for the merchant to approve the exact amount', async ({ page, context }) => {
    const { run, ref } = await freshStage(context);
    await open(page, `/bakipay/checkout/${ref('kavita')}`);
    await page.getByRole('button', { name: 'Pay ₹2,001 (clear both)' }).click();
    await expect(page.getByRole('heading', { name: /Waiting for the shop to approve ₹2,001/ })).toBeVisible();
    const merchant = await context.newPage();
    await open(merchant, `/bakipay/merchant?run=${run('bakipay')}`);
    await merchant.getByRole('button', { name: 'Approve exactly ₹2,001' }).click();
    await expect(page.getByRole('heading', { name: '₹2,001 received' })).toBeVisible();
  });

  test('BK-06 a stale quote asks for fresh consent with the updated split', async ({ page, context }) => {
    const { run, ref } = await freshStage(context);
    await open(page, `/bakipay/checkout/${ref('ramesh')}`);
    await page.getByRole('button', { name: 'Pay another amount' }).click();
    await page.getByLabel('Amount in rupees').fill('1240');
    await page.getByRole('button', { name: 'Review payment' }).click();
    await expect(page.getByRole('heading', { name: 'Review payment' })).toBeVisible();
    await api(context, 'POST', `/demo/runs/${run('bakipay')}/inject`, { action: 'ramesh-balance-change' });
    await page.getByRole('button', { name: 'Pay ₹1,240' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'This balance changed. Review the updated amount.' })).toBeVisible();
    await expect(page.locator('dl.kv').filter({ hasText: 'Old dues after this payment' })).toContainText('₹50');
    await page.getByRole('button', { name: 'Pay ₹1,240' }).click();
    await expect(page.getByRole('heading', { name: '₹1,240 received' })).toBeVisible();
    const m = await api(context, 'GET', `/runs/${run('bakipay')}/bakipay/merchant`);
    expect(m.summary.receiptCount).toBe(1);
  });

  test('BK-06 a timeout shows "checking", then resolves once after refresh', async ({ page, context }, info) => {
    const { run, ref } = await freshStage(context);
    await api(context, 'POST', `/demo/runs/${run('bakipay')}/provider`, { nextOutcome: 'TIMEOUT_THEN_SUCCESS' });
    await open(page, `/bakipay/checkout/${ref('ramesh')}`);
    await page.getByRole('button', { name: 'Pay ₹300 only' }).click();
    await expect(page.getByRole('heading', { name: "We're checking the payment status" }).or(page.getByRole('heading', { name: '₹300 received' }))).toBeVisible();
    await shot(page, info, 'bk-checking');
    await page.reload();
    // after a refresh the customer sees the receipt (still processing) or the bill with "Last payment: ₹300 received"
    await expect(page.getByRole('heading', { name: '₹300 received' }).or(page.getByText(/Last payment: ₹300 received · PW-BK-001/))).toBeVisible({ timeout: 15000 });
    const m = await api(context, 'GET', `/runs/${run('bakipay')}/bakipay/merchant`);
    expect(m.summary.receiptCount).toBe(1);
  });

  test('BK-07 a shared scan shows no balances until the bound persona is chosen', async ({ browser, context }, info) => {
    const { ref } = await freshStage(context);
    const stranger = await browser.newContext({ viewport: info.project.use.viewport ?? undefined });
    const p = await stranger.newPage();
    await open(p, `/bakipay/checkout/${ref('ramesh')}`);
    await expect(p.getByRole('heading', { name: "Who's paying?" })).toBeVisible();
    await expect(p.getByText('Sharma General Store')).toBeVisible();
    await expect(p.getByText('₹940')).toHaveCount(0);
    await expect(p.getByText('Atta')).toHaveCount(0);
    await shot(p, info, 'bk-shared-scan');
    await stranger.close();
  });
});
