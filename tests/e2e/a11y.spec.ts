import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { api, freshStage, shot } from './fixtures';

async function axe(page: import('@playwright/test').Page) {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  return r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`);
}

test.describe('Accessibility and language', () => {
  test('QA-04 axe finds no serious or critical issues on the core screens', async ({ page, context }) => {
    const { run, ref } = await freshStage(context);
    const pages = [
      '/demo',
      `/bakipay/checkout/${ref('ramesh')}`,
      `/bakipay/merchant?run=${run('bakipay')}`,
      `/aajkikamai?run=${run('ak-normal')}`,
      `/aajkikamai?run=${run('ak-reversed')}`,
      `/jod?run=${run('jod-mismatch')}`,
      '/demo/results',
      '/demo/roadmap',
    ];
    const problems: string[] = [];
    for (const p of pages) {
      await page.goto(p);
      await page.locator('h1').first().waitFor();
      await page.waitForTimeout(300);
      problems.push(...(await axe(page)).map((x) => `${p} → ${x}`));
    }
    await page.goto(`/jod?run=${run('jod-mismatch')}`);
    await page.getByRole('button', { name: 'Use sample records' }).click();
    await page.getByRole('heading', { name: 'Review your records' }).waitFor();
    problems.push(...(await axe(page)).map((x) => `jod review → ${x}`));
    expect(problems).toEqual([]);
  });

  test('QA-04 keyboard only: Ramesh pays ₹1,240 without a mouse and focus lands on the receipt', async ({ page, context }, info) => {
    test.skip(info.project.name === 'phone', 'keyboard pass runs on desktop');
    const { ref } = await freshStage(context);
    await page.goto(`/bakipay/checkout/${ref('ramesh')}`);
    await expect(page.getByRole('heading', { name: 'Your bill' })).toBeFocused();
    const pay = page.getByRole('button', { name: 'Pay ₹1,240' });
    for (let i = 0; i < 15 && !(await pay.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab');
    await expect(pay).toBeFocused();
    await shot(page, info, 'kbd-focus-pay');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: '₹1,240 received' })).toBeFocused();
  });

  test('Hinglish switch keeps amounts and the same meaning on critical lines', async ({ page, context }, info) => {
    const { run, ref } = await freshStage(context);
    await page.goto(`/bakipay/checkout/${ref('ramesh')}`);
    await page.getByRole('button', { name: 'Hinglish' }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'hi-Latn');
    await expect(page.getByText('Ramesh ji, aap hamesha poora clear karte ho — ₹1,240 ek saath kar dein?')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Pay ₹1,240' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Ye galat hai' })).toBeVisible();
    await expect(page.getByText('₹940', { exact: true }).first()).toBeVisible();
    await shot(page, info, 'hinglish-checkout');
    await page.goto(`/aajkikamai?run=${run('ak-normal')}`);
    await expect(page.getByText('Time nikal gaya. Payout status check karein.')).toBeVisible();
    await page.getByRole('button', { name: 'EN' }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en-IN');
  });

  test('QA-05 reduced motion keeps the flow working', async ({ browser, context }, info) => {
    test.skip(info.project.name === 'desktop', 'one pass is enough');
    const { ref } = await freshStage(context);
    const rm = await browser.newContext({ reducedMotion: 'reduce', storageState: await context.storageState(), viewport: { width: 390, height: 844 } });
    const page = await rm.newPage();
    await page.goto(`/bakipay/checkout/${ref('ramesh')}`);
    await page.getByRole('button', { name: 'Pay ₹300 only' }).click();
    await expect(page.getByRole('heading', { name: '₹300 received' })).toBeVisible();
    await rm.close();
  });

  test('QA-03 direct links and reload keep the persisted state', async ({ page, context }) => {
    const { run } = await freshStage(context);
    await page.goto(`/jod?run=${run('jod-normal')}`);
    await page.getByRole('button', { name: 'Use sample records' }).click();
    await page.getByRole('button', { name: 'Separate income' }).click();
    await expect(page.locator('.refund-hero')).toContainText('₹7,32,000');
    await page.reload();
    await expect(page.locator('.refund-hero')).toContainText('₹7,32,000');
    const v = await api(context, 'GET', `/runs/${run('jod-normal')}/jod`);
    expect(v.taxCase.incentiveChoice).toBe('SEPARATE');
  });
});

test.describe('Stage', () => {
  test('STAGE the projector shell runs BakiPay in its frames, updates the wallet bar live, and labels targets honestly', async ({ page }, info) => {
    test.skip(info.project.name === 'phone', 'the stage is the projector view');
    await page.goto('/stage');
    await page.getByRole('button', { name: 'Start the demo' }).click();
    await expect(page.getByRole('navigation', { name: 'Demo scenes' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Live balances' })).toContainText(/Imran · landed in bank\s*₹1,480/);
    await page.getByRole('button', { name: /Start timer/ }).click();
    await expect(page.getByText(/Demo result — timing live · target 0:22/)).toBeVisible();
    const phone = page.frameLocator('iframe[title="Customer\'s phone (demo)"]');
    await phone.getByRole('button', { name: 'Simulate scan' }).click();
    await phone.getByRole('button', { name: 'Pay ₹1,240' }).click();
    await expect(phone.getByRole('heading', { name: '₹1,240 received' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Live balances' })).toContainText(/Collected today\s*₹1,240/);
    await expect(page.getByText(/Demo result — timed live · target 0:22/)).toBeVisible();
    // theme picker: all three palettes re-theme the stage and its frames without a reload
    for (const v of ['A · Paytm True', 'B · Navy + Gold', 'C · Orange Fixed']) {
      await page.getByRole('button', { name: v }).click();
      await expect(page.locator('html')).toHaveAttribute('data-palette', v[0].toLowerCase());
      await expect(phone.getByRole('heading', { name: '₹1,240 received' })).toBeVisible();
    }
    await shot(page, info, 'stage-bakipay');
    expect(await axe(page)).toEqual([]);
    await page.getByRole('button', { name: 'Result' }).click();
    await expect(page.getByText('22 seconds + 8 seconds + 4 minutes.')).toBeVisible();
    await expect(page.getByText(/Targets from the plan, not measurements/)).toBeVisible();
    await expect(page.getByText('₹1,240 collected')).toBeVisible();
    await shot(page, info, 'stage-result');
  });
});
