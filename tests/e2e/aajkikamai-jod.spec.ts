import { expect, test } from '@playwright/test';
import { api, freshStage, seeMoney, shot } from './fixtures';

test.describe('AajKiKamai', () => {
  test('AK-01 one tap releases ₹2,106 (₹0 fee, ₹234 stays); wallet ₹2,226; paying the mechanic ₹1,500 leaves ₹726', async ({ page, context }, info) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message)); // regression: the count-up must never crash the page
    const { run } = await freshStage(context);
    await page.goto(`/aajkikamai?run=${run('ak-normal')}`);
    await expect(page.getByRole('heading', { name: 'Your earnings' })).toBeVisible();
    await expect(page.getByText('Verified by platform records (synthetic)')).toBeVisible();
    await seeMoney(page, '₹2,340');
    await expect(page.getByText('Payout lands Tue 1 Dec (fixture schedule), 6 days away.')).toBeVisible();
    await expect(page.getByText('90% now · ₹234 stays till Tuesday · ₹0 fee · not a loan → Demo balance · Imran')).toBeVisible();
    await shot(page, info, 'ak-home', true);
    await page.getByRole('button', { name: 'Release ₹2,106' }).click();
    await expect(page.getByRole('heading', { name: '₹2,106 released' })).toBeFocused();
    const receipt = page.locator('.receipt');
    await expect(receipt).toContainText('₹2,226');
    await expect(receipt).toContainText('DEMO-AK-001');
    await expect(page.getByText("₹2,106 released. ₹234 held till Tuesday's settlement. 0 fee. 0 loan.")).toBeVisible();
    await expect(page.getByText('Prepared from your records · amounts from code').first()).toBeVisible();
    await shot(page, info, 'ak-receipt', true);
    await page.getByRole('button', { name: 'Pay mechanic ₹1,500' }).click();
    await expect(page.getByText('Paid. You work tomorrow.')).toBeVisible();
    await expect(page.getByText(/Wallet now ₹726/)).toBeVisible();
    const v = await api(context, 'GET', `/runs/${run('ak-normal')}/aajkikamai`);
    expect(v.rider.balancePaise).toBe(72600);
    expect(errors).toEqual([]);
  });

  test('AK-02 a ₹1,500 release leaves ₹606 available and ₹234 for settlement', async ({ page, context }, info) => {
    const { run } = await freshStage(context);
    await page.goto(`/aajkikamai?run=${run('ak-normal')}`);
    await page.getByRole('button', { name: 'Release a different amount' }).click();
    await page.getByRole('button', { name: /₹1,500 · bike repair/ }).click();
    await page.getByRole('button', { name: 'Review release' }).click();
    const after = page.locator('dl.kv').filter({ hasText: 'Still available to release' });
    await expect(after).toContainText('₹606');
    await expect(after).toContainText('₹234');
    await expect(after).toContainText('₹840');
    await shot(page, info, 'ak-review');
    await page.getByRole('button', { name: 'Release ₹1,500' }).click();
    await expect(page.getByRole('heading', { name: '₹1,500 released' })).toBeVisible();
    await page.getByRole('button', { name: 'Back to earnings' }).click();
    await expect(page.getByRole('button', { name: 'Release ₹606' })).toBeVisible();
  });

  test('AK-03 reversed ₹45 is held and named; ₹2,065 released; ₹230 stays; dialog focus returns; dispute needs consent', async ({ page, context }, info) => {
    const { run } = await freshStage(context);
    await page.goto(`/aajkikamai?run=${run('ak-reversed')}`);
    const hold = page.locator('.hold-card');
    await expect(hold).toContainText('1 delivery held: Swiggy order #4821 · ₹45');
    await expect(hold).toContainText('A ₹45 delivery was reversed. That amount is under review (order #4821');
    await expect(page.getByRole('button', { name: 'Release ₹2,065' })).toBeVisible();
    await expect(page.getByText(/₹45 held · rest released/)).toBeVisible();
    await shot(page, info, 'ak-reversed-home', true);
    const why = page.getByRole('button', { name: 'See why' });
    await why.click();
    await expect(page.getByRole('dialog', { name: 'Why is ₹45 on hold?' })).toContainText('₹2,295');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(why).toBeFocused();
    await page.getByRole('button', { name: 'Open demo dispute' }).click();
    const d = page.getByRole('dialog', { name: /Dispute reversal of order #4821/ });
    await d.getByRole('button', { name: 'Submit for review' }).click();
    await expect(d.getByRole('alert')).toContainText('Tick the box');
    await d.getByRole('checkbox').check();
    await d.getByRole('button', { name: 'Submit for review' }).click();
    await expect(hold).toContainText('Dispute ref #4821 filed');
    await page.getByRole('button', { name: 'Release ₹2,065' }).click();
    await expect(page.getByRole('heading', { name: '₹2,065 released' })).toBeVisible();
    const receipt = page.locator('.receipt');
    await expect(receipt).toContainText('₹2,185');
    await expect(receipt).toContainText('₹230');
    await expect(receipt).toContainText('₹45');
  });

  test('AK-06 a declined release says no money moved and frees the amount', async ({ page, context }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const { run } = await freshStage(context);
    await api(context, 'POST', `/demo/runs/${run('ak-normal')}/provider`, { nextOutcome: 'DECLINE' });
    await page.goto(`/aajkikamai?run=${run('ak-normal')}`);
    await page.getByRole('button', { name: 'Release ₹2,106' }).click();
    await expect(page.getByRole('heading', { name: "The release didn't go through" })).toBeVisible();
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('heading', { name: 'Your earnings' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Release ₹2,106' })).toBeVisible({ timeout: 15000 });
    expect(errors).toEqual([]);
  });
});

test.describe('JOD', () => {
  test.beforeEach(async ({ context }) => {
    await context.route(/incometax\.gov\.in/, (r) => r.fulfill({ status: 200, body: 'official portal (blocked in tests)' }));
  });

  test('JD-01/03/07 normal: ₹7,20,000 → ₹7,32,000 with "Separate income"; ₹3,960 estimate; confirm every flag; handoff, submission and verification distinct', async ({ page, context }, info) => {
    const { run } = await freshStage(context);
    await page.goto(`/jod?run=${run('jod-normal')}`);
    await expect(page.getByRole('heading', { name: 'Prepare your return' })).toBeVisible();
    await shot(page, info, 'jod-start');
    await page.getByRole('button', { name: 'Use connected records' }).click();
    await expect(page.getByRole('heading', { name: 'Review your records' })).toBeVisible();
    await expect(page.getByText('No Form 16')).toBeVisible();
    await expect(page.locator('.stmt-grid')).toContainText('194-O · 0.1%');
    await expect(page.locator('.stmt-total')).toContainText('₹7,20,000');
    await expect(page.locator('.stmt-total')).toContainText('₹3,960');
    const rows = page.getByRole('table', { name: 'Statements vs tax records' });
    await expect(rows).toContainText('₹1,32,000');
    await expect(rows.getByRole('button', { name: '₹12,000 to confirm' })).toBeVisible();
    await expect(page.locator('.refund-hero')).toContainText('₹3,960');
    await shot(page, info, 'jod-review', true);
    await page.getByRole('button', { name: 'View evidence for Rapido' }).click();
    await expect(page.getByRole('dialog', { name: 'Evidence: Rapido' })).toContainText('payout + incentive');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Separate income' }).click();
    await expect(page.getByText('Declared gross ₹7,32,000. Estimated refund stays ₹3,960: tax is ₹0 either way.')).toBeVisible();
    await expect(page.locator('.refund-hero')).toContainText('6% of ₹7,32,000 = ₹43,920 profit');
    await page.getByRole('button', { name: 'Review & file — ₹99' }).click();
    await expect(page.getByRole('heading', { name: 'Confirm every flagged entry' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Approve draft' })).toBeDisabled();
    await page.getByRole('checkbox', { name: /checked these rows/ }).check();
    await page.getByRole('checkbox', { name: 'The ₹12,000 is treated as: Separate income.' }).check();
    await page.getByRole('button', { name: 'Approve draft' }).click();
    await expect(page.getByRole('heading', { name: 'Review-ready draft' })).toBeVisible();
    const sum = page.getByRole('table', { name: 'Filing summary' });
    await expect(sum).toContainText('₹7,32,000');
    await expect(sum).toContainText('₹43,920');
    await expect(sum).toContainText('₹3,960');
    await expect(page.getByText('ITR-4 · Section 44AD', { exact: true })).toBeVisible();
    await expect(page.getByText('Practice portal · nothing is filed')).toBeVisible();
    await shot(page, info, 'jod-draft', true);
    const link = page.getByRole('link', { name: /Go to official e-Filing/ });
    await expect(link).toHaveAttribute('href', 'https://www.incometax.gov.in/iec/foportal/');
    await expect(link).toHaveAttribute('target', '_blank');
    const [popup] = await Promise.all([page.waitForEvent('popup'), link.click()]);
    await popup.close();
    await expect(page.getByText('Handoff opened. Filing still happens on the official portal.')).toBeVisible();
    const st = page.locator('dl.kv').filter({ hasText: 'Official portal' });
    await expect(st).toContainText('Opened');
    await expect(st.locator('dd').nth(1)).toHaveText('Not yet');
    await page.getByRole('button', { name: 'Practice submit & e-verify' }).click();
    await expect(page.getByRole('heading', { name: 'Review-ready draft done' })).toBeVisible();
    await expect(page.getByText('Practice submission and practice e-verify recorded.')).toBeVisible();
    await expect(st).toContainText(/Practice recorded \(PRACTICE-ACK-\d{6}\)/);
    await expect(st).toContainText('Practice verified');
    await shot(page, info, 'jod-verified', true);
    const ak = await api(context, 'GET', `/runs/${run('ak-normal')}/aajkikamai`);
    expect(ak.rider.balancePaise).toBe(12000);
  });

  test('JD-02 "Already in the total" keeps ₹7,20,000; "Need to verify" blocks approval', async ({ page, context }) => {
    const { run } = await freshStage(context);
    await page.goto(`/jod?run=${run('jod-normal')}`);
    await page.getByRole('button', { name: 'Use connected records' }).click();
    await page.getByRole('button', { name: 'Need to verify' }).click();
    await page.getByRole('button', { name: 'Review & file — ₹99' }).click();
    await page.getByRole('checkbox', { name: /checked these rows/ }).check();
    await expect(page.getByText('Answer the ₹12,000 question first.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Approve draft' })).toBeDisabled();
    await page.getByRole('button', { name: 'Back' }).click();
    await page.getByRole('button', { name: 'Already in the total' }).click();
    await expect(page.locator('.refund-hero')).toContainText('6% of ₹7,20,000 = ₹43,200 profit');
    await page.getByRole('button', { name: 'Review & file — ₹99' }).click();
    await page.getByRole('checkbox', { name: 'The ₹12,000 is treated as: Already in the total.' }).check();
    await page.getByRole('button', { name: 'Approve draft' }).click();
    await expect(page.getByRole('table', { name: 'Filing summary' })).toContainText('₹7,20,000');
  });

  test('JD-04 mismatch: ₹1,560 matched, ₹2,400 held for the deductor, acknowledged before approval', async ({ page, context }, info) => {
    const { run } = await freshStage(context);
    await page.goto(`/jod?run=${run('jod-mismatch')}`);
    await page.getByRole('button', { name: 'Use connected records' }).click();
    const hold = page.locator('.hold-card').filter({ hasText: 'unmatched' });
    await expect(hold).toContainText('₹2,400 unmatched · Zomato');
    await expect(hold).toContainText("Zomato hasn't reported it yet.");
    await expect(page.locator('.refund-hero')).toContainText('₹1,560');
    await expect(page.locator('.refund-hero')).toContainText("+ ₹2,400 awaiting the deductor's confirmation (not included)");
    await page.getByRole('button', { name: 'Separate income' }).click();
    await shot(page, info, 'jod-mismatch-review', true);
    await page.getByRole('button', { name: 'Review & file — ₹99' }).click();
    await page.getByRole('checkbox', { name: /checked these rows/ }).check();
    await page.getByRole('checkbox', { name: /treated as: Separate income/ }).check();
    await expect(page.getByRole('button', { name: 'Approve draft' })).toBeDisabled();
    await page.getByRole('checkbox', { name: /Keep the ₹2,400 as a follow-up task/ }).check();
    await page.getByRole('button', { name: 'Approve draft' }).click();
    await expect(page.getByRole('table', { name: 'Filing summary' })).toContainText('₹1,560');
    await expect(page.getByText(/Based on matched credits only \(₹1,560\). The ₹2,400 awaiting the deductor is not included./)).toBeVisible();
    await expect(page.getByText('Ask Zomato to check TDS of ₹2,400')).toBeVisible();
    await shot(page, info, 'jod-mismatch-draft', true);
  });

  test('JD-05 cash receipts route to tax review with no estimate; wrong year is refused', async ({ page, context }) => {
    const { run } = await freshStage(context);
    await page.goto(`/jod?run=${run('jod-normal')}`);
    await page.getByRole('radio', { name: /^FY 2024–25/ }).check();
    await page.getByRole('button', { name: 'Use connected records' }).click();
    await expect(page.getByRole('alert')).toContainText('only prepares FY 2025–26');
    await page.getByRole('radio', { name: 'FY 2025–26 · AY 2026–27' }).check();
    await page.getByRole('button', { name: 'Use connected records' }).click();
    await page.getByRole('button', { name: 'Your situation' }).click();
    await page.getByRole('radio', { name: 'Some in cash' }).check();
    await expect(page.getByText('Needs tax review').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Review & file — ₹99' })).toBeDisabled();
    await expect(page.getByText('No draft or estimate for cases that need tax review.')).toBeVisible();
  });
});
