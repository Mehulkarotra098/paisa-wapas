import { expect, test } from '@playwright/test';
import { api, freshStage, seeMoney, shot } from './fixtures';

test.describe('AajKiKamai', () => {
  test('AK-01 releases the ₹2,106 maximum with ₹0 fee; ₹234 stays; demo balance ₹2,226', async ({ page, context }, info) => {
    const { run } = await freshStage(context);
    await page.goto(`/aajkikamai?run=${run('ak-normal')}`);
    await expect(page.getByRole('heading', { name: 'Your earnings' })).toBeVisible();
    await seeMoney(page, '₹2,106');
    await expect(page.getByRole('table', { name: 'How the available amount is worked out' })).toContainText('₹2,340');
    await expect(page.getByLabel('Amount in rupees')).toHaveValue('2106');
    await shot(page, info, 'ak-home');
    await page.getByRole('button', { name: 'Review release' }).click();
    await expect(page.getByRole('heading', { name: 'Review release' })).toBeVisible();
    const review = page.locator('.panel').first();
    await expect(review).toContainText('₹0');
    await expect(review).toContainText('Demo balance · Imran');
    await expect(review).toContainText('₹234');
    await shot(page, info, 'ak-review');
    await page.getByRole('button', { name: /Confirm release of ₹2,106/ }).click();
    await expect(page.getByRole('heading', { name: 'Earnings released' })).toBeVisible();
    await expect(page.locator('.receipt')).toContainText('₹2,226');
    await expect(page.locator('.receipt')).toContainText('DEMO-AK-001');
    await shot(page, info, 'ak-receipt', true);
    const v = await api(context, 'GET', `/runs/${run('ak-normal')}/aajkikamai`);
    expect(v.rider.balancePaise).toBe(222600);
  });

  test('AK-02 a ₹1,500 release leaves ₹606 available and ₹234 for settlement', async ({ page, context }) => {
    const { run } = await freshStage(context);
    await page.goto(`/aajkikamai?run=${run('ak-normal')}`);
    await page.getByRole('button', { name: /₹1,500 · bike repair/ }).click();
    await page.getByRole('button', { name: 'Review release' }).click();
    const after = page.locator('dl.kv').filter({ hasText: 'Still available to release' });
    await expect(after).toContainText('₹606');
    await expect(after).toContainText('₹234');
    await expect(after).toContainText('₹840');
    await page.getByRole('button', { name: /Confirm release of ₹1,500/ }).click();
    await expect(page.getByRole('heading', { name: 'Earnings released' })).toBeVisible();
    await page.getByRole('button', { name: 'Back to earnings' }).click();
    await seeMoney(page, '₹606');
  });

  test('AK-03 reversed ₹45 is held and named; ₹2,065 released; ₹230 retained; dialog focus returns', async ({ page, context }, info) => {
    const { run } = await freshStage(context);
    await page.goto(`/aajkikamai?run=${run('ak-reversed')}`);
    await expect(page.getByRole('heading', { name: '₹45 under review' })).toBeVisible();
    await expect(page.getByText(/A ₹45 delivery was reversed. That amount is under review \(order #4821/)).toBeVisible();
    await seeMoney(page, '₹2,065');
    await shot(page, info, 'ak-reversed-home', true);
    const why = page.getByRole('button', { name: 'See why' });
    await why.click();
    await expect(page.getByRole('dialog', { name: 'Why is ₹45 on hold?' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(why).toBeFocused();
    await page.getByRole('button', { name: 'Open demo dispute' }).click();
    const d = page.getByRole('dialog', { name: /Dispute reversal of order #4821/ });
    await d.getByRole('button', { name: 'Submit for review' }).click();
    await expect(d.getByRole('alert')).toContainText('Tick the box');
    await d.getByRole('checkbox').check();
    await d.getByRole('button', { name: 'Submit for review' }).click();
    await expect(page.getByText(/submitted for review/)).toBeVisible();
    await page.getByRole('button', { name: 'Review release' }).click();
    await page.getByRole('button', { name: /Confirm release of ₹2,065/ }).click();
    await expect(page.getByRole('heading', { name: 'Earnings released' })).toBeVisible();
    await expect(page.locator('.receipt')).toContainText('₹2,185');
    await expect(page.locator('.receipt')).toContainText('₹230');
    await expect(page.locator('.receipt')).toContainText('₹45');
  });

  test('AK-06 a declined release says no money moved and frees the amount', async ({ page, context }) => {
    const { run } = await freshStage(context);
    await api(context, 'POST', `/demo/runs/${run('ak-normal')}/provider`, { nextOutcome: 'DECLINE' });
    await page.goto(`/aajkikamai?run=${run('ak-normal')}`);
    await page.getByRole('button', { name: 'Review release' }).click();
    await page.getByRole('button', { name: /Confirm release of ₹2,106/ }).click();
    await expect(page.getByRole('heading', { name: "The release didn't go through" })).toBeVisible();
    await page.getByRole('button', { name: 'Try again' }).click();
    await seeMoney(page, '₹2,106');
  });
});

test.describe('JOD', () => {
  test.beforeEach(async ({ context }) => {
    await context.route(/incometax\.gov\.in/, (r) => r.fulfill({ status: 200, body: 'official portal (blocked in tests)' }));
  });

  test('JD-01/03/07 normal: ₹7,20,000 → ₹7,32,000 after confirming the incentive; ITR-4 demo; ₹3,960 estimate; distinct handoff states', async ({ page, context }, info) => {
    const { run } = await freshStage(context);
    await page.goto(`/jod?run=${run('jod-normal')}`);
    await expect(page.getByRole('heading', { name: 'Prepare your return' })).toBeVisible();
    await shot(page, info, 'jod-start');
    await page.getByRole('button', { name: 'Use sample records' }).click();
    await expect(page.getByRole('heading', { name: 'Review your records' })).toBeVisible();
    const rows = page.getByRole('table', { name: 'Statements vs tax records' });
    await expect(rows).toContainText('₹3,60,000');
    await expect(rows).toContainText('₹1,32,000');
    await expect(rows).toContainText('₹7,20,000');
    await expect(page.getByRole('button', { name: 'Prepare review-ready draft' })).toBeDisabled();
    await shot(page, info, 'jod-review', true);
    await page.getByRole('button', { name: 'View evidence for Rapido' }).click();
    await expect(page.getByRole('dialog', { name: 'Evidence: Rapido' })).toContainText('payout + incentive');
    await page.keyboard.press('Escape');
    await page.getByRole('checkbox', { name: /checked these rows/ }).check();
    await page.getByRole('radio', { name: /Separate incentive/ }).check();
    await expect(page.locator('aside dl.kv')).toContainText('₹7,32,000');
    await page.getByRole('button', { name: 'Prepare review-ready draft' }).click();
    await expect(page.getByRole('heading', { name: 'Review-ready draft' })).toBeVisible();
    const sum = page.getByRole('table', { name: 'Filing summary' });
    await expect(sum).toContainText('₹7,32,000');
    await expect(sum).toContainText('₹43,920');
    await expect(page.getByText('ITR-4 · Section 44AD (demo)')).toBeVisible();
    await seeMoney(page, '₹3,960');
    await expect(page.getByText('Estimated refund (illustrative)')).toHaveCount(2); // filing summary + next-steps panel
    await shot(page, info, 'jod-draft', true);
    // approval first; nothing else is offered before it
    await expect(page.getByRole('button', { name: 'Simulate submission (demo)' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Approve draft' }).click();
    const link = page.getByRole('link', { name: /Go to official e-Filing/ });
    await expect(link).toHaveAttribute('href', 'https://www.incometax.gov.in/iec/foportal/');
    await expect(link).toHaveAttribute('target', '_blank');
    const [popup] = await Promise.all([page.waitForEvent('popup'), link.click()]);
    await popup.close();
    await expect(page.getByText('Handoff opened. Filing still happens on the official portal.')).toBeVisible();
    await expect(page.locator('dl.kv').filter({ hasText: 'Official portal' })).toContainText('Opened');
    await expect(page.locator('dl.kv').filter({ hasText: 'Official portal' })).toContainText('Submission');
    await page.getByRole('button', { name: 'Simulate submission (demo)' }).click();
    await expect(page.getByText(/Demo acknowledgment DEMO-ACK-\d{6}/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Simulate e-verification (demo)' })).toBeDisabled();
    await page.getByRole('button', { name: 'Fill demo code' }).click();
    await page.getByRole('button', { name: 'Simulate e-verification (demo)' }).click();
    await expect(page.getByText('Demo e-verification recorded').first()).toBeVisible();
    await shot(page, info, 'jod-verified', true);
    const ak = await api(context, 'GET', `/runs/${run('ak-normal')}/aajkikamai`);
    expect(ak.rider.balancePaise).toBe(12000); // the estimate never enters a demo balance
  });

  test('JD-02 already included keeps ₹7,20,000; need to verify blocks the draft', async ({ page, context }) => {
    const { run } = await freshStage(context);
    await page.goto(`/jod?run=${run('jod-normal')}`);
    await page.getByRole('button', { name: 'Use sample records' }).click();
    await page.getByRole('checkbox', { name: /checked these rows/ }).check();
    await page.getByRole('radio', { name: /Need to verify/ }).check();
    await expect(page.getByRole('button', { name: 'Prepare review-ready draft' })).toBeDisabled();
    await expect(page.locator('aside')).toContainText('Waiting for your choice');
    await page.getByRole('radio', { name: /Already included/ }).check();
    await expect(page.locator('aside dl.kv')).toContainText('₹7,20,000');
    await page.getByRole('button', { name: 'Prepare review-ready draft' }).click();
    await expect(page.getByRole('table', { name: 'Filing summary' })).toContainText('₹7,20,000');
  });

  test('JD-04 mismatch: ₹1,560 matched, ₹2,400 awaiting deductor, acknowledged before the draft', async ({ page, context }, info) => {
    const { run } = await freshStage(context);
    await page.goto(`/jod?run=${run('jod-mismatch')}`);
    await page.getByRole('button', { name: 'Use sample records' }).click();
    await expect(page.getByText(/₹2,400 appears on your statement, but hasn't matched the tax record/)).toBeVisible();
    await page.getByRole('checkbox', { name: /checked these rows/ }).check();
    await page.getByRole('radio', { name: /Separate incentive/ }).check();
    await expect(page.getByRole('button', { name: 'Prepare review-ready draft' })).toBeDisabled();
    await shot(page, info, 'jod-mismatch-review', true);
    await page.getByRole('checkbox', { name: /Keep the ₹2,400 as a follow-up task/ }).check();
    await page.getByRole('button', { name: 'Prepare review-ready draft' }).click();
    await seeMoney(page, '₹1,560');
    await expect(page.getByText(/Based on matched credits only \(₹1,560\). The ₹2,400 awaiting the deductor is not included./)).toBeVisible();
    await expect(page.getByText('Ask Zomato to check TDS of ₹2,400')).toBeVisible();
    await shot(page, info, 'jod-mismatch-draft', true);
  });

  test('JD-05 cash receipts route to tax review with no estimate; wrong year is refused', async ({ page, context }) => {
    const { run } = await freshStage(context);
    await page.goto(`/jod?run=${run('jod-normal')}`);
    await page.getByRole('radio', { name: /^FY 2024–25/ }).check();
    await page.getByRole('button', { name: 'Use sample records' }).click();
    await expect(page.getByRole('alert')).toContainText('only prepares FY 2025–26');
    await page.getByRole('radio', { name: 'FY 2025–26 · AY 2026–27' }).check();
    await page.getByRole('button', { name: 'Use sample records' }).click();
    await page.getByRole('radio', { name: 'Some in cash' }).check();
    await expect(page.getByText('Needs tax review').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Prepare review-ready draft' })).toBeDisabled();
    await expect(page.getByText('No draft or estimate for cases that need tax review.')).toBeVisible();
  });
});
