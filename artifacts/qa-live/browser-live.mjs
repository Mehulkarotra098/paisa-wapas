// Headless browser pass on the public link: stage + BakiPay + JOD by clicking, three viewports.
// Usage: node artifacts/qa-live/browser-live.mjs [baseUrl]
import { chromium } from '@playwright/test';
import { chromiumPath } from '../../scripts/pw-browser.mjs';

const BASE = process.argv[2] ?? 'https://paisa-wapas.vercel.app';
const OUT = 'artifacts/qa-live';
const HOSTED = 'Live online demo · synthetic data · mock payments, no real money';
const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`);
};

const browser = await chromium.launch({ executablePath: chromiumPath() });

async function overflow(page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}
async function waitText(scope, text, timeout = 20000) {
  await scope.getByText(text).first().waitFor({ state: 'visible', timeout });
}

for (const vp of [
  { name: 'laptop-1440x626', width: 1440, height: 626 },
  { name: 'desktop-1920x1080', width: 1920, height: 1080 },
  { name: 'phone-390x844', width: 390, height: 844, phone: true },
]) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 1, isMobile: Boolean(vp.phone), hasTouch: Boolean(vp.phone) });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  try {
    const t0 = Date.now();
    await page.goto(BASE + '/stage', { waitUntil: 'networkidle' });
    const loadMs = Date.now() - t0;
    await page.getByRole('button', { name: 'Start the demo' }).click();
    await page.getByRole('navigation', { name: 'Demo scenes' }).waitFor({ timeout: 20000 });
    await waitText(page, HOSTED);
    check(`[${vp.name}] stage starts; hosted note reads "${HOSTED}"`, true, `first load ${loadMs} ms`);
    const ov0 = await overflow(page);
    check(`[${vp.name}] no horizontal overflow on stage`, ov0 <= 0, `overflow=${ov0}px`);

    if (!vp.phone) {
      const phone = page.frameLocator('iframe[title="Customer\'s phone (demo)"]');
      await phone.getByRole('button', { name: 'Simulate scan' }).click();
      await phone.getByRole('button', { name: 'Pay ₹1,240' }).click();
      await phone.getByRole('heading', { name: '₹1,240 received' }).waitFor({ timeout: 20000 });
      const wallet = page.getByRole('region', { name: 'Live balances' });
      await wallet.getByText(/Collected today\s*₹1,240/).waitFor({ timeout: 15000 });
      check(`[${vp.name}] BakiPay by clicking: ₹1,240 received, wallet bar updates (polling)`, true);
      await page.screenshot({ path: `${OUT}/${vp.name}-stage-bakipay.png` });
      let themeOk = true;
      for (const v of ['A · Paytm True', 'B · Navy + Gold', 'C · Orange Fixed']) {
        await page.getByRole('button', { name: v }).click();
        const pal = await page.locator('html').getAttribute('data-palette');
        if (pal !== v[0].toLowerCase()) themeOk = false;
        await page.screenshot({ path: `${OUT}/${vp.name}-theme-${v[0].toLowerCase()}.png` });
      }
      check(`[${vp.name}] theme picker A/B/C sets data-palette`, themeOk);
      // JOD tab, inside its frame
      await page.getByRole('navigation', { name: 'Demo scenes' }).getByRole('button', { name: /JOD/ }).click();
      const jod = page.frameLocator('.wide-frame iframe');
      await jod.getByRole('button', { name: 'Use sample records' }).click({ timeout: 20000 });
      await jod.getByRole('heading', { name: 'Review your records' }).waitFor({ timeout: 20000 });
      await jod.getByRole('button', { name: 'Separate income' }).click();
      await jod.getByRole('button', { name: 'Review & file — ₹99' }).click();
      await jod.getByRole('checkbox', { name: /checked these rows/ }).check();
      await jod.getByRole('checkbox', { name: 'The ₹12,000 is treated as: Separate income.' }).check();
      await jod.getByRole('button', { name: 'Approve draft' }).click();
      await jod.getByRole('heading', { name: 'Review-ready draft' }).waitFor({ timeout: 20000 });
      await jod.getByRole('button', { name: 'Submit & e-verify (demo)' }).click();
      await jod.getByRole('heading', { name: 'Review-ready draft done' }).waitFor({ timeout: 20000 });
      check(`[${vp.name}] JOD by clicking: draft approved, demo submission + e-verification done`, true);
      await page.screenshot({ path: `${OUT}/${vp.name}-stage-jod-done.png` });
      const ov1 = await overflow(page);
      check(`[${vp.name}] no horizontal overflow after journeys`, ov1 <= 0, `overflow=${ov1}px`);
    } else {
      await page.screenshot({ path: `${OUT}/${vp.name}-stage.png` });
      // phone: the customer and rider screens directly (the stage is the projector view)
      const stage = await (await ctx.request.get(BASE + '/api/demo/stage')).json();
      const baki = stage.scenes.find((s) => s.scene === 'bakipay');
      const ref = baki.checkouts.find((c) => c.customerId === 'ramesh').ref;
      await page.goto(`${BASE}/bakipay/checkout/${ref}`, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: 'Pay ₹1,240' }).click();
      await page.getByRole('heading', { name: '₹1,240 received' }).waitFor({ timeout: 20000 });
      check(`[${vp.name}] BakiPay checkout on phone: ₹1,240 received`, (await overflow(page)) <= 0);
      await page.screenshot({ path: `${OUT}/${vp.name}-bakipay-receipt.png` });
      const jodRun = stage.scenes.find((s) => s.scene === 'jod-normal').run.id;
      await page.goto(`${BASE}/jod?run=${jodRun}`, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: 'Use sample records' }).click();
      await page.getByRole('heading', { name: 'Review your records' }).waitFor({ timeout: 20000 });
      await page.getByRole('button', { name: 'Separate income' }).click();
      await page.getByRole('button', { name: 'Review & file — ₹99' }).click();
      await page.getByRole('checkbox', { name: /checked these rows/ }).check();
      await page.getByRole('checkbox', { name: 'The ₹12,000 is treated as: Separate income.' }).check();
      await page.getByRole('button', { name: 'Approve draft' }).click();
      await page.getByRole('heading', { name: 'Review-ready draft' }).waitFor({ timeout: 20000 });
      await page.getByRole('button', { name: 'Submit & e-verify (demo)' }).click();
      await page.getByRole('heading', { name: 'Review-ready draft done' }).waitFor({ timeout: 20000 });
      check(`[${vp.name}] JOD on phone: demo submission + e-verification done`, (await overflow(page)) <= 0, `overflow=${await overflow(page)}px`);
      await page.screenshot({ path: `${OUT}/${vp.name}-jod-done.png` });
    }
  } catch (e) {
    check(`[${vp.name}] journey`, false, e.message.split('\n')[0]);
    await page.screenshot({ path: `${OUT}/${vp.name}-FAILED.png` }).catch(() => {});
  }
  check(`[${vp.name}] no console errors`, errors.length === 0, errors.slice(0, 3).join(' | '));
  await ctx.close();
}
await browser.close();
console.log(`\n${results.filter((r) => r.ok).length}/${results.length} checks passed`);
