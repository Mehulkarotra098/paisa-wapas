// After a stage payment on the hosted link, how long until the merchant frame shows it (no SSE, polling)?
import { chromium } from '@playwright/test';
import { chromiumPath } from '../../scripts/pw-browser.mjs';

const BASE = process.argv[2] ?? 'https://paisa-wapas.vercel.app';
const browser = await chromium.launch({ executablePath: chromiumPath() });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
await page.goto(BASE + '/stage', { waitUntil: 'networkidle' });
await page.getByRole('button', { name: 'Start the demo' }).click();
await page.getByRole('navigation', { name: 'Demo scenes' }).waitFor({ timeout: 20000 });
const phone = page.frameLocator('iframe[title="Customer\'s phone (demo)"]');
const merchant = page.frameLocator('.merchant-frame iframe');
await phone.getByRole('button', { name: 'Simulate scan' }).click();
await phone.getByRole('button', { name: 'Pay ₹1,240' }).click();
await phone.getByRole('heading', { name: '₹1,240 received' }).waitFor({ timeout: 20000 });
const t0 = Date.now();
let seen = null;
for (let i = 0; i < 40; i++) {
  const txt = await merchant.locator('body').innerText().catch(() => '');
  if (/DEMO-BK-001/.test(txt) && /1 receipt/.test(txt)) {
    seen = Date.now() - t0;
    break;
  }
  await page.waitForTimeout(250);
}
console.log(seen === null ? 'FAIL merchant frame did not show DEMO-BK-001 within 10 s' : `PASS merchant frame showed DEMO-BK-001 and "1 receipt" ${seen} ms after the customer receipt`);
await page.screenshot({ path: 'artifacts/qa-live/laptop-1440x900-merchant-caught-up.png' });
await browser.close();
