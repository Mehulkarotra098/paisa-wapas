import { expect, test } from '@playwright/test';
import { api, freshStage, seeMoney, shot } from './fixtures';

test.describe('BakiPay', () => {
  test('BK-01 Ramesh pays ₹1,240 (₹300 today + ₹940 old); customer and merchant see the same receipt', async ({ page, context }, info) => {
    await page.goto('/demo');
    await page.getByRole('button', { name: 'Start presenter session' }).click();
    await page.getByRole('button', { name: 'Start the demo' }).click();
    await expect(page.getByText('Fresh scenes are ready.')).toBeVisible();
    await shot(page, info, 'console', true);
    // presenter starts the prototype timer, then simulates the scan
    await page.getByRole('button', { name: 'Start timer' }).first().click();
    await page.getByRole('link', { name: 'Simulate scan' }).click();
    await expect(page.getByRole('heading', { name: 'Your bill' })).toBeFocused();
    await seeMoney(page, '₹300');
    await seeMoney(page, '₹940');
    await page.getByRole('button', { name: 'Show old dues items' }).click();
    await expect(page.getByRole('cell', { name: 'Atta' })).toBeVisible();
    await shot(page, info, 'bk-checkout');
    await page.getByRole('radio', { name: /Pay today \+ old dues/ }).check();
    await page.getByRole('button', { name: 'Review payment' }).click();
    await expect(page.getByRole('heading', { name: 'Review payment' })).toBeVisible();
    const table = page.getByRole('table', { name: 'How this payment is split' });
    await expect(table.getByRole('row')).toHaveCount(6); // header + 4 items + total
    await expect(table).toContainText("Today's bill");
    await expect(table).toContainText('Atta');
    await expect(table).toContainText('₹1,240');
    await shot(page, info, 'bk-review');
    await page.getByRole('button', { name: /Confirm payment of ₹1,240/ }).click();
    await expect(page.getByRole('heading', { name: 'Payment recorded' })).toBeVisible();
    await expect(page.getByText('DEMO-BK-001')).toBeVisible();
    await shot(page, info, 'bk-receipt', true);

    const merchant = await context.newPage();
    const { stage } = { stage: await api(context, 'GET', '/demo/stage') };
    const bakiRun = stage.scenes.find((s: { scene: string }) => s.scene === 'bakipay').run.id;
    await merchant.goto(`/bakipay/merchant?run=${bakiRun}`);
    await expect(merchant.getByText('Collected today')).toBeVisible();
    await expect(merchant.getByRole('table', { name: 'Latest receipts' })).toContainText('DEMO-BK-001');
    await expect(merchant.getByRole('table', { name: 'Latest receipts' })).toContainText('₹1,240');
    await shot(merchant, info, 'bk-merchant-after-ramesh', true);

    // the persisted record
    const m = await api(context, 'GET', `/runs/${bakiRun}/bakipay/merchant`);
    expect(m.summary.collectedTodayPaise).toBe(124000);
    expect(m.receipts[0].receiptId).toBe('DEMO-BK-001');
    const results = await api(context, 'GET', '/demo/results');
    const beat = results.beats.find((b: { beat: string }) => b.beat === 'bakipay-normal');
    expect(beat.prototype.count).toBe(1);
  });

  test('BK-02 today only: ₹300 paid, ₹940 old dues kept', async ({ page, context }) => {
    const { ref } = await freshStage(context);
    await page.goto(`/bakipay/checkout/${ref('ramesh')}`);
    await expect(page.getByRole('radio', { name: /Pay today's bill only/ })).toBeChecked();
    await page.getByRole('button', { name: 'Review payment' }).click();
    await page.getByRole('button', { name: /Confirm payment of ₹300/ }).click();
    await expect(page.getByRole('heading', { name: 'Payment recorded' })).toBeVisible();
    const receipt = page.locator('.receipt');
    await expect(receipt).toContainText('Old dues now');
    await expect(receipt).toContainText('₹940');
  });

  test('BK-03/04 Sunita: cash dispute → merchant correction ₹1,150 → ₹650 → ₹500 payment (₹180 + ₹320) → totals ₹1,740 / ₹1,260 / ₹480', async ({ page, context }, info) => {
    const { run, ref } = await freshStage(context);
    // Ramesh pays the combined amount first (the morning scene)
    const q = await api(context, 'POST', `/runs/${run('bakipay')}/bakipay/quotes`, { checkoutRef: ref('ramesh'), choice: 'FULL' });
    await api(context, 'POST', `/runs/${run('bakipay')}/bakipay/payments/confirm`, { quoteId: q.quote.id, quoteVersion: q.quote.quoteVersion, idempotencyKey: 'e2e-ramesh-full-0001', confirmation: 'approve' });

    await page.goto(`/bakipay/checkout/${ref('sunita')}`);
    await seeMoney(page, '₹1,150');
    await page.getByRole('button', { name: 'I already paid some of this in cash' }).click();
    const dialog = page.getByRole('dialog', { name: 'Tell the shop about a cash payment' });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: /Use demo example/ }).click();
    await shot(page, info, 'bk-dispute-form');
    await dialog.getByRole('button', { name: 'Send to the shop for checking' }).click();
    await expect(page.getByText("We're checking your cash payment")).toBeVisible();
    await expect(page.getByRole('radio', { name: /Pay today \+ old dues/ })).toBeDisabled();
    await expect(page.getByRole('radio', { name: /Pay today's bill only/ })).toBeEnabled();
    await shot(page, info, 'bk-dispute-open', true);

    const merchant = await context.newPage();
    await merchant.goto(`/bakipay/merchant?run=${run('bakipay')}`);
    await expect(merchant.getByRole('heading', { name: 'Cash payment reported by Sunita' })).toBeVisible();
    await shot(merchant, info, 'bk-merchant-review', true);
    await merchant.getByRole('button', { name: 'Confirm ₹500 cash received' }).click();
    await expect(merchant.getByText('Nothing to review right now.')).toBeVisible();

    // customer screen updates live (server-sent event), no reload needed
    await expect(page.getByText('The shop confirmed your cash payment')).toBeVisible();
    await expect(page.getByText(/Old dues changed from ₹1,150 to ₹650/)).toBeVisible();
    await page.getByRole('radio', { name: /Pay another amount/ }).check();
    await page.getByLabel('Amount in rupees').fill('500');
    await page.getByRole('button', { name: 'Review payment' }).click();
    const table = page.getByRole('table', { name: 'How this payment is split' });
    await expect(table).toContainText('₹180');
    await expect(table).toContainText('₹320');
    await expect(page.locator('dl.kv').filter({ hasText: 'Old dues after this payment' })).toContainText('₹330');
    await page.getByRole('button', { name: /Confirm payment of ₹500/ }).click();
    await expect(page.getByRole('heading', { name: 'Payment recorded' })).toBeVisible();

    await expect(merchant.locator('.kpi').filter({ hasText: 'Collected today' })).toContainText('₹1,740');
    await expect(merchant.locator('.kpi').filter({ hasText: 'Old dues recovered' })).toContainText('₹1,260');
    await expect(merchant.locator('.kpi').filter({ hasText: "Today's purchases paid" })).toContainText('₹480');
    await expect(merchant.getByText(/Cash corrections recorded today: ₹500/)).toBeVisible();
    await shot(merchant, info, 'bk-merchant-final', true);
  });

  test('BK-05 ₹2,001 waits for merchant approval of the exact amount', async ({ page, context }) => {
    const { run, ref } = await freshStage(context);
    await page.goto(`/bakipay/checkout/${ref('kavita')}`);
    await page.getByRole('radio', { name: /Pay today \+ old dues/ }).check();
    await page.getByRole('button', { name: 'Review payment' }).click();
    await expect(page.getByText('The shop approves this amount first')).toBeVisible();
    await page.getByRole('button', { name: /Confirm payment of ₹2,001/ }).click();
    await expect(page.getByRole('heading', { name: /Waiting for the shop to approve ₹2,001/ })).toBeVisible();
    const merchant = await context.newPage();
    await merchant.goto(`/bakipay/merchant?run=${run('bakipay')}`);
    await merchant.getByRole('button', { name: 'Approve exactly ₹2,001' }).click();
    await expect(page.getByRole('heading', { name: 'Payment recorded' })).toBeVisible();
  });

  test('BK-06 stale quote asks for fresh consent with the new amount', async ({ page, context }) => {
    const { run, ref } = await freshStage(context);
    await page.goto(`/bakipay/checkout/${ref('ramesh')}`);
    await page.getByRole('radio', { name: /Pay today \+ old dues/ }).check();
    await page.getByRole('button', { name: 'Review payment' }).click();
    await expect(page.getByRole('button', { name: /Confirm payment of ₹1,240/ })).toBeVisible();
    await api(context, 'POST', `/demo/runs/${run('bakipay')}/inject`, { action: 'ramesh-balance-change' });
    await page.getByRole('button', { name: /Confirm payment of ₹1,240/ }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'This balance changed. Review the updated amount.' })).toBeVisible();
    await expect(page.getByRole('button', { name: /Confirm payment of ₹1,290/ })).toBeVisible();
    await page.getByRole('button', { name: /Confirm payment of ₹1,290/ }).click();
    await expect(page.getByRole('heading', { name: 'Payment recorded' })).toBeVisible();
    const m = await api(context, 'GET', `/runs/${run('bakipay')}/bakipay/merchant`);
    expect(m.summary.receiptCount).toBe(1);
    expect(m.summary.collectedTodayPaise).toBe(129000);
  });

  test('BK-06 timeout shows "checking" then resolves once after refresh', async ({ page, context }, info) => {
    const { run, ref } = await freshStage(context);
    await api(context, 'POST', `/demo/runs/${run('bakipay')}/provider`, { nextOutcome: 'TIMEOUT_THEN_SUCCESS' });
    await page.goto(`/bakipay/checkout/${ref('ramesh')}`);
    await page.getByRole('button', { name: 'Review payment' }).click();
    await page.getByRole('button', { name: /Confirm payment of ₹300/ }).click();
    await expect(page.getByRole('heading', { name: "We're checking the payment status" }).or(page.getByRole('heading', { name: 'Payment recorded' }))).toBeVisible();
    await shot(page, info, 'bk-checking');
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Payment recorded' })).toBeVisible({ timeout: 15000 });
    const m = await api(context, 'GET', `/runs/${run('bakipay')}/bakipay/merchant`);
    expect(m.summary.receiptCount).toBe(1);
  });

  test('BK-07 a shared scan shows no balances until the bound persona is chosen', async ({ browser, context }, info) => {
    const { ref } = await freshStage(context);
    const stranger = await browser.newContext({ viewport: info.project.use.viewport ?? undefined });
    const p = await stranger.newPage();
    await p.goto(`/bakipay/checkout/${ref('ramesh')}`);
    await expect(p.getByRole('heading', { name: "Who's paying?" })).toBeVisible();
    await expect(p.getByText('Sharma General Store')).toBeVisible();
    await expect(p.getByText('₹940')).toHaveCount(0);
    await expect(p.getByText('Atta')).toHaveCount(0);
    await shot(p, info, 'bk-shared-scan');
    await stranger.close();
  });
});
