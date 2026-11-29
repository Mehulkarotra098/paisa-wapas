import { expect, test } from '@playwright/test';
import { api, freshStage, seeMoney, shot } from './fixtures';

test.describe('BakiPay', () => {
  test('BK-01 Ramesh pays ₹1,240 (₹300 today + ₹940 old) in one tap after seeing the split; customer and merchant share the receipt', async ({ page, context }, info) => {
    await page.goto('/demo');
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
    await expect(page.getByText('₹300 today + ₹940 old dues → Sharma General Store · simulated')).toBeVisible();
    await shot(page, info, 'bk-checkout');
    await page.getByRole('button', { name: 'Pay ₹1,240' }).click();
    await expect(page.getByRole('heading', { name: '₹1,240 received' })).toBeFocused();
    await expect(page.getByText('DEMO-BK-001')).toBeVisible();
    const receipt = page.locator('.receipt');
    await expect(receipt).toContainText('Atta');
    await expect(receipt.locator('dl.kv').filter({ hasText: 'Baki now' })).toContainText('₹0');
    await expect(page.getByText('Soundbox (simulated): "₹1,240 received."')).toBeVisible();
    await shot(page, info, 'bk-receipt', true);

    const stage = await api(context, 'GET', '/demo/stage');
    const bakiRun = stage.scenes.find((s: { scene: string }) => s.scene === 'bakipay').run.id;
    const merchant = await context.newPage();
    await merchant.goto(`/bakipay/merchant?run=${bakiRun}`);
    await expect(merchant.getByRole('table', { name: 'Latest receipts' })).toContainText('DEMO-BK-001');
    await expect(merchant.getByRole('table', { name: 'Latest receipts' })).toContainText('₹1,240');
    const pending = merchant.getByRole('table', { name: 'Pending baki' });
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
    await page.goto(`/bakipay/checkout/${ref('ramesh')}`);
    await page.getByRole('button', { name: 'Pay ₹300 only' }).click();
    await expect(page.getByRole('heading', { name: '₹300 received' })).toBeVisible();
    await expect(page.locator('.receipt dl.kv').filter({ hasText: 'Baki now' })).toContainText('₹940');
  });

  test('BK-03/04 Sunita: "This is wrong" → ₹500 held → merchant "Yes, received" → ₹1,150 → ₹650 → ₹500 (₹180 + ₹320) → ₹330; totals ₹1,740 / ₹1,260 / ₹480', async ({ page, context }, info) => {
    const { run, ref } = await freshStage(context);
    const q = await api(context, 'POST', `/runs/${run('bakipay')}/bakipay/quotes`, { checkoutRef: ref('ramesh'), choice: 'FULL' });
    await api(context, 'POST', `/runs/${run('bakipay')}/bakipay/payments/confirm`, { quoteId: q.quote.id, quoteVersion: q.quote.quoteVersion, idempotencyKey: 'e2e-ramesh-full-0001', confirmation: 'approve' });

    await page.goto(`/bakipay/checkout/${ref('sunita')}`);
    await seeMoney(page, '₹1,150');
    await expect(page.getByText('₹500 now, the rest later?')).toBeVisible();
    await page.getByRole('button', { name: 'This is wrong' }).click();
    await expect(page.getByRole('heading', { name: "What's wrong?" })).toBeVisible();
    await expect(page.getByLabel('Cash amount (rupees)')).toHaveValue('500');
    await shot(page, info, 'bk-dispute-form');
    await page.getByRole('button', { name: 'Tuesday, cash' }).click();
    const hold = page.locator('.hold-card');
    await expect(hold).toContainText('₹500 held');
    await expect(hold).toContainText('Held');
    await expect(hold).toContainText("Sunita says it was paid Tuesday, cash. Not in the shop's ledger yet.");
    await expect(page.getByRole('button', { name: 'Pay ₹180' })).toBeVisible();
    await shot(page, info, 'bk-dispute-open', true);

    const merchant = await context.newPage();
    await merchant.goto(`/bakipay/merchant?run=${run('bakipay')}`);
    await expect(merchant.getByRole('heading', { name: 'Cash payment reported by Sunita' })).toBeVisible();
    await shot(merchant, info, 'bk-merchant-review', true);
    await merchant.getByRole('button', { name: 'Yes, ₹500 received' }).click();
    await expect(merchant.getByText('Nothing to review right now.')).toBeVisible();

    await expect(page.getByText('The shop confirmed your cash payment')).toBeVisible();
    await expect(page.locator('s.money')).toHaveText('₹1,150');
    await seeMoney(page, '₹650');
    await expect(page.getByText('₹650 + ₹180 = ₹830, or ₹500 now?')).toBeVisible();
    await expect(page.getByText('₹180 today + ₹320 old dues → Sharma General Store · simulated')).toBeVisible();
    await page.getByRole('button', { name: 'Pay ₹500' }).click();
    await expect(page.getByRole('heading', { name: '₹500 received' })).toBeVisible();
    await expect(page.locator('.receipt dl.kv').filter({ hasText: 'Baki now' })).toContainText('₹330');

    await expect(merchant.locator('.kpi').filter({ hasText: 'Collected today' })).toContainText('₹1,740');
    await expect(merchant.locator('.kpi').filter({ hasText: 'Old dues recovered' })).toContainText('₹1,260');
    await expect(merchant.locator('.kpi').filter({ hasText: "Today's purchases paid" })).toContainText('₹480');
    await expect(merchant.getByText(/Cash corrections recorded today: ₹500/)).toBeVisible();
    await shot(merchant, info, 'bk-merchant-final', true);
  });

  test('BK-03b merchant "Not received" keeps ₹1,150 and tells the customer why', async ({ page, context }) => {
    const { run, ref } = await freshStage(context);
    await page.goto(`/bakipay/checkout/${ref('sunita')}`);
    await page.getByRole('button', { name: 'This is wrong' }).click();
    await page.getByRole('button', { name: 'Tuesday, cash' }).click();
    const merchant = await context.newPage();
    await merchant.goto(`/bakipay/merchant?run=${run('bakipay')}`);
    await merchant.getByRole('button', { name: 'Not received' }).click();
    await expect(page.getByText("The shop couldn't confirm your cash payment")).toBeVisible();
    await expect(page.getByText(/Not found in the shop's records for that day/)).toBeVisible();
    await seeMoney(page, '₹1,150');
  });

  test('BK-05 ₹2,001 waits for the merchant to approve the exact amount', async ({ page, context }) => {
    const { run, ref } = await freshStage(context);
    await page.goto(`/bakipay/checkout/${ref('kavita')}`);
    await page.getByRole('button', { name: 'Pay ₹2,001 (clear both)' }).click();
    await expect(page.getByRole('heading', { name: /Waiting for the shop to approve ₹2,001/ })).toBeVisible();
    const merchant = await context.newPage();
    await merchant.goto(`/bakipay/merchant?run=${run('bakipay')}`);
    await merchant.getByRole('button', { name: 'Approve exactly ₹2,001' }).click();
    await expect(page.getByRole('heading', { name: '₹2,001 received' })).toBeVisible();
  });

  test('BK-06 a stale quote asks for fresh consent with the updated split', async ({ page, context }) => {
    const { run, ref } = await freshStage(context);
    await page.goto(`/bakipay/checkout/${ref('ramesh')}`);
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
    await page.goto(`/bakipay/checkout/${ref('ramesh')}`);
    await page.getByRole('button', { name: 'Pay ₹300 only' }).click();
    await expect(page.getByRole('heading', { name: "We're checking the payment status" }).or(page.getByRole('heading', { name: '₹300 received' }))).toBeVisible();
    await shot(page, info, 'bk-checking');
    await page.reload();
    // after a refresh the customer sees the receipt (still processing) or the bill with "Last payment: ₹300 received"
    await expect(page.getByRole('heading', { name: '₹300 received' }).or(page.getByText(/Last payment: ₹300 received · DEMO-BK-001/))).toBeVisible({ timeout: 15000 });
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
