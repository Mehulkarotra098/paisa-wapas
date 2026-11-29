import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { api, freshStage, shot } from './fixtures';

async function axe(page: import('@playwright/test').Page) {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  const serious = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  return serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`);
}

test.describe('Accessibility and language', () => {
  test('QA-04 axe finds no serious or critical issues on the core screens', async ({ page, context }) => {
    const { run, ref } = await freshStage(context);
    const pages = [
      '/demo',
      `/bakipay/checkout/${ref('ramesh')}`,
      `/bakipay/merchant?run=${run('bakipay')}`,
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
    // JOD review and draft
    await page.goto(`/jod?run=${run('jod-mismatch')}`);
    await page.getByRole('button', { name: 'Use sample records' }).click();
    await page.getByRole('heading', { name: 'Review your records' }).waitFor();
    problems.push(...(await axe(page)).map((x) => `jod review → ${x}`));
    expect(problems).toEqual([]);
  });

  test('QA-04 keyboard only: Ramesh pays the combined amount without a mouse', async ({ page, context }, info) => {
    test.skip(info.project.name === 'phone', 'keyboard pass runs on desktop');
    const { ref } = await freshStage(context);
    await page.goto(`/bakipay/checkout/${ref('ramesh')}`);
    await expect(page.getByRole('heading', { name: 'Your bill' })).toBeFocused();
    // tab to the radio group, arrow to the combined option
    const radioToday = page.getByRole('radio', { name: /Pay today's bill only/ });
    for (let i = 0; i < 12 && !(await radioToday.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab');
    await expect(radioToday).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('radio', { name: /Pay today \+ old dues/ })).toBeChecked();
    await shot(page, info, 'kbd-focus-radio');
    const review = page.getByRole('button', { name: 'Review payment' });
    for (let i = 0; i < 6 && !(await review.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab');
    await expect(review).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'Review payment' })).toBeFocused();
    const confirm = page.getByRole('button', { name: /Confirm payment of ₹1,240/ });
    for (let i = 0; i < 10 && !(await confirm.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab');
    await expect(confirm).toBeFocused();
    await shot(page, info, 'kbd-focus-confirm');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'Payment recorded' })).toBeFocused();
  });

  test('Hinglish switch keeps amounts and changes the critical actions', async ({ page, context }, info) => {
    const { run, ref } = await freshStage(context);
    await page.goto(`/bakipay/checkout/${ref('ramesh')}`);
    await page.getByRole('button', { name: 'Hinglish' }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'hi-Latn');
    await expect(page.getByText('Aaj ka bill abhi de sakte hain. Purana baki baad mein de sakte hain.', { exact: false })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Payment check karein' })).toBeVisible();
    await expect(page.getByText('₹940', { exact: true }).first()).toBeVisible();
    await shot(page, info, 'hinglish-checkout');
    await page.goto(`/aajkikamai?run=${run('ak-reversed')}`);
    await expect(page.getByText(/₹45 ki delivery reverse hui hai. Yeh amount review mein hai/)).toBeVisible();
    await page.getByRole('button', { name: 'EN' }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en-IN');
  });

  test('QA-05 reduced motion keeps the flow working and readable', async ({ browser, context }, info) => {
    test.skip(info.project.name === 'desktop', 'one pass is enough');
    const { ref } = await freshStage(context);
    const state = await context.storageState();
    const rm = await browser.newContext({ reducedMotion: 'reduce', storageState: state, viewport: { width: 390, height: 844 } });
    const page = await rm.newPage();
    await page.goto(`/bakipay/checkout/${ref('ramesh')}`);
    await page.getByRole('button', { name: 'Review payment' }).click();
    await page.getByRole('button', { name: /Confirm payment of ₹300/ }).click();
    await expect(page.getByRole('heading', { name: 'Payment recorded' })).toBeVisible();
    await rm.close();
  });

  test('QA-03 direct links and reload keep the persisted state', async ({ page, context }) => {
    const { run } = await freshStage(context);
    await page.goto(`/jod?run=${run('jod-normal')}`);
    await page.getByRole('button', { name: 'Use sample records' }).click();
    await page.getByRole('checkbox', { name: /checked these rows/ }).check();
    await page.reload();
    await expect(page.getByRole('checkbox', { name: /checked these rows/ })).toBeChecked();
    const v = await api(context, 'GET', `/runs/${run('jod-normal')}/jod`);
    expect(v.taxCase.rowsConfirmed).toBe(true);
  });
});
