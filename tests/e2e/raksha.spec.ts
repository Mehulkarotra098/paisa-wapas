import { expect, test, type Page } from '@playwright/test';
import { api, freshStage, shot } from './fixtures';

/** JOD up to the demo e-verification, through the real screens. */
async function jodToVerified(page: Page, runId: string, mismatch: boolean) {
  await page.goto(`/jod?run=${runId}`);
  await page.getByRole('button', { name: 'Use connected records' }).click();
  await expect(page.getByRole('heading', { name: 'Review your records' })).toBeVisible();
  await page.getByRole('button', { name: 'Separate income' }).click();
  await page.getByRole('button', { name: 'Review & file — ₹99' }).click();
  await page.getByRole('checkbox', { name: /checked these rows/ }).check();
  await page.getByRole('checkbox', { name: 'The ₹12,000 is treated as: Separate income.' }).check();
  if (mismatch) await page.getByRole('checkbox', { name: /Keep the ₹2,400 as a follow-up task/ }).check();
  await page.getByRole('button', { name: 'Approve draft' }).click();
  await expect(page.getByRole('heading', { name: 'Review-ready draft' })).toBeVisible();
  await page.getByRole('button', { name: 'Practice submit & e-verify' }).click();
  await expect(page.getByRole('heading', { name: 'Review-ready draft done' })).toBeVisible();
}

test.describe('Raksha (the refund becomes cover)', () => {
  test.beforeEach(async ({ context }) => {
    await context.route(/incometax\.gov\.in/, (r) => r.fulfill({ status: 200, body: 'official portal (blocked in tests)' }));
  });

  test('RK-01 normal: ₹999 of the ₹3,960 estimate becomes a ₹10 lakh demo cover for Ammi; ₹2,961 to the bank if approved', async ({ page, context }, info) => {
    const { run } = await freshStage(context);
    await jodToVerified(page, run('jod-normal'), false);
    const card = page.locator('.raksha-card');
    await expect(card).toContainText('Refund aane par — poora bank mein rakhein, ya ₹999 se Ammi ke liye ₹10 lakh ka accident cover lein. Baaki ₹2,961 bank mein.');
    await expect(card).toContainText('When the refund arrives: keep it all in your bank, or turn ₹999 of it into a ₹10 lakh accident cover for Ammi. The rest, ₹2,961, goes to your bank.');
    await expect(card).toContainText('Test cover · not a real policy');
    await expect(card).toContainText('₹999 and ₹499 are pricing hypotheses based on published tiers, not quotes. No partnership exists.');
    await expect(card).toContainText('Nominee: Ammi (mother)');
    await shot(page, info, 'raksha-offer', true);
    await card.getByRole('button', { name: 'Protect Ammi — ₹999' }).click();
    await expect(page.getByRole('heading', { name: 'Confirm the cover' })).toBeFocused();
    await expect(card).toContainText('₹10 lakh · accidental death + permanent disability');
    await expect(card).toContainText('₹999 from the refund');
    await expect(card).toContainText('In a real product the premium is taken only when the refund is paid');
    await card.getByRole('button', { name: 'Confirm' }).click();
    await expect(card).toContainText('₹10 lakh test cover active for Ammi.');
    await expect(card).toContainText('₹2,961 lands in your bank if the refund is approved.');
    await shot(page, info, 'raksha-covered', true);
    const v = await api(context, 'GET', `/runs/${run('jod-normal')}/jod`);
    expect(v.raksha).toMatchObject({ plan: '10L', premiumPaise: 99900, toBankPaise: 296100 });
    const ak = await api(context, 'GET', `/runs/${run('ak-normal')}/aajkikamai`);
    expect(ak.summary.expectedPaise).toBe(234000); // JOD never touches AajKiKamai money
  });

  test('RK-02 exception: ₹1,560 verified → ₹5 lakh for ₹499, ₹1,061 to the bank, upgrade to ₹10 lakh queued', async ({ page, context }, info) => {
    const { run } = await freshStage(context);
    await jodToVerified(page, run('jod-mismatch'), true);
    const card = page.locator('.raksha-card');
    await expect(card).toContainText('₹1,560 verified abhi — aaj ₹499 mein ₹5 lakh ka cover shuru karein; ₹2,400 aane par ₹10 lakh tak upgrade.');
    await card.getByRole('button', { name: 'Protect Ammi — ₹499' }).click();
    await card.getByRole('button', { name: 'Confirm' }).click();
    await expect(card).toContainText('₹5 lakh test cover active for Ammi.');
    await expect(card).toContainText('₹1,061 lands in your bank if the refund is approved.');
    await expect(card).toContainText('Upgrade queued');
    await expect(card).toContainText('Upgrade queued: ₹10 lakh when the ₹2,400 is confirmed and claimed — ₹500 more from that refund, ₹1,900 more to your bank (total ₹2,961).');
    await shot(page, info, 'raksha-exception', true);
  });

  test('RK-03 "Keep it all in my bank" changes nothing and the offer can come back', async ({ page, context }) => {
    const { run } = await freshStage(context);
    await jodToVerified(page, run('jod-normal'), false);
    const card = page.locator('.raksha-card');
    await card.getByRole('button', { name: 'Keep it all in my bank' }).click();
    await expect(card).toContainText('Nothing changes: the whole estimate stays with your refund.');
    const v = await api(context, 'GET', `/runs/${run('jod-normal')}/jod`);
    expect(v.raksha).toBeNull();
    await card.getByRole('button', { name: 'Show the cover option again' }).click();
    await expect(card.getByRole('button', { name: 'Protect Ammi — ₹999' })).toBeVisible();
  });
});
