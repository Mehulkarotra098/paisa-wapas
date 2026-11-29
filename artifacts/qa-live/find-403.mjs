// Which request returns 403 on first visit to /stage? Usage: node artifacts/qa-live/find-403.mjs [baseUrl]
import { chromium } from '@playwright/test';
import { chromiumPath } from '../../scripts/pw-browser.mjs';

const BASE = process.argv[2] ?? 'https://paisa-wapas.vercel.app';
const browser = await chromium.launch({ executablePath: chromiumPath() });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 626 } })).newPage();
page.on('response', async (r) => {
  if (r.status() >= 400) {
    let body = '';
    try {
      body = (await r.text()).slice(0, 200);
    } catch {}
    console.log(`${r.status()} ${r.request().method()} ${r.url().replace(BASE, '')}  ${body}`);
  }
});
await page.goto(BASE + '/stage', { waitUntil: 'networkidle' });
console.log('--- loaded /stage (before Start)');
await page.getByRole('button', { name: 'Start the demo' }).click();
await page.getByRole('navigation', { name: 'Demo scenes' }).waitFor({ timeout: 20000 });
await page.waitForTimeout(4000);
console.log('--- after Start the demo + 4 s of polling');
await browser.close();
