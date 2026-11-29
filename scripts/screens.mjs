// Screenshot matrix: core screens at phone, tablet, projector, laptop and 200% zoom sizes.
// Starts its own server on a scratch demo DB, drives the flows through the real API, captures
// docs/screens/matrix/<size>-<screen>.png and reports any horizontal overflow.
//   npm run build && npm run screens
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, existsSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { chromiumPath } from './pw-browser.mjs';

const PORT = Number(process.env.PW_SCREENS_PORT ?? 4175);
const BASE = `http://127.0.0.1:${PORT}`;
const OUT = 'docs/screens/matrix';
const DB = 'data/screens.demo.db';
for (const f of [DB, `${DB}-wal`, `${DB}-shm`]) if (existsSync(f)) rmSync(f);
mkdirSync(OUT, { recursive: true });

const server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'dist/server/index.mjs'], {
  env: { ...process.env, PORT: String(PORT), PW_DB_PATH: DB, PW_PROVIDER_LATENCY_MS: '0' },
  stdio: 'ignore',
});
const stop = () => server.kill();
process.on('exit', stop);

async function waitUp() {
  for (let i = 0; i < 50; i++) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) return;
    } catch {
      /* not yet */
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('server did not start');
}

const SIZES = [
  { name: '360', width: 360, height: 780, mobile: true },
  { name: '390', width: 390, height: 844, mobile: true },
  { name: '768', width: 768, height: 1024, mobile: true },
  { name: '1440x900', width: 1440, height: 900 },
  { name: '1440x626', width: 1440, height: 626 },
  { name: 'zoom200', width: 720, height: 450 },
];

await waitUp();
const browser = await chromium.launch({ executablePath: chromiumPath() });
const report = [];
for (const size of SIZES) {
  const ctx = await browser.newContext({ viewport: { width: size.width, height: size.height }, deviceScaleFactor: 1, isMobile: !!size.mobile, hasTouch: !!size.mobile });
  const H = { 'x-pw-demo': '1' };
  const post = async (path, data = {}) => (await ctx.request.post(`${BASE}/api${path}`, { headers: H, data })).json();
  await post('/demo/presenter');
  const stage = await post('/demo/stage');
  const run = (k) => stage.scenes.find((s) => s.scene === k).run.id;
  const ref = (c) => stage.scenes.find((s) => s.scene === 'bakipay').checkouts.find((x) => x.customerId === c).ref;
  const page = await ctx.newPage();
  const snap = async (name, path, prep) => {
    await page.goto(BASE + path);
    await page.locator('h1').first().waitFor();
    if (prep) await prep();
    await page.waitForTimeout(300);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    report.push({ size: size.name, screen: name, horizontalOverflowPx: overflow });
    await page.screenshot({ path: `${OUT}/${size.name}-${name}.png`, fullPage: false });
    if (size.name === '390' || size.name === '1440x900') await page.screenshot({ path: `${OUT}/${size.name}-${name}-full.png`, fullPage: true });
  };

  await snap('console', '/demo');
  await snap('bk-bill', `/bakipay/checkout/${ref('ramesh')}`);
  await snap('bk-review', `/bakipay/checkout/${ref('ramesh')}`, async () => {
    await page.getByRole('button', { name: 'Pay another amount' }).click();
    await page.getByLabel('Amount in rupees').fill('1240');
    await page.getByRole('button', { name: 'Review payment' }).click();
    await page.getByRole('heading', { name: 'Review payment' }).waitFor();
  });
  await snap('bk-receipt', `/bakipay/checkout/${ref('ramesh')}`, async () => {
    await page.getByRole('button', { name: 'Pay ₹1,240' }).click();
    await page.getByRole('heading', { name: '₹1,240 received' }).waitFor();
  });
  await post(`/runs/${run('bakipay')}/bakipay/disputes`, { checkoutRef: ref('sunita'), amountPaise: 50000, claimedDate: 'Tue 24 Nov', note: 'Paid ₹500 cash at the counter' });
  await snap('bk-sunita-dispute', `/bakipay/checkout/${ref('sunita')}`);
  await snap('bk-merchant', `/bakipay/merchant?run=${run('bakipay')}`);
  await snap('ak-normal', `/aajkikamai?run=${run('ak-normal')}`);
  await snap('ak-row', `/aajkikamai?run=${run('ak-normal')}`, async () => {
    await page.getByRole('button', { name: /^XYZ/ }).click();
    await page.getByRole('button', { name: 'Check payout status', exact: true }).waitFor();
  });
  await snap('ak-tonight', `/aajkikamai?run=${run('ak-reversed')}`);
  await snap('ak-review', `/aajkikamai?run=${run('ak-reversed')}`, async () => {
    await page.getByRole('button', { name: '₹1,000', exact: true }).click();
    await page.getByRole('button', { name: 'Review release' }).click();
    await page.getByRole('heading', { name: 'Review early release' }).waitFor();
  });
  // JOD mismatch review with rows confirmed
  const jm = run('jod-mismatch');
  const c1 = await post(`/runs/${jm}/jod/cases`, { fy: '2025-26' });
  const cid = c1.taxCase.id;
  await post(`/runs/${jm}/jod/cases/${cid}/import`, { sampleSet: 'complete' });
  await snap('jod-review-mismatch', `/jod/review/${cid}?run=${jm}`);
  // JOD normal draft
  const jn = run('jod-normal');
  const c2 = await post(`/runs/${jn}/jod/cases`, { fy: '2025-26' });
  const nid = c2.taxCase.id;
  let v = await post(`/runs/${jn}/jod/cases/${nid}/import`, { sampleSet: 'complete' });
  v = await post(`/runs/${jn}/jod/cases/${nid}/confirmations`, { field: 'rowsConfirmed', value: true, caseVersion: v.taxCase.version });
  v = await post(`/runs/${jn}/jod/cases/${nid}/confirmations`, { field: 'incentive', value: 'SEPARATE', caseVersion: v.taxCase.version });
  await post(`/runs/${jn}/jod/cases/${nid}/draft`);
  await snap('jod-draft', `/jod/draft/${nid}?run=${jn}`);
  await snap('results', '/demo/results');
  await snap('roadmap', '/demo/roadmap');
  if (size.name === '1440x900') await snap('split', `/demo/split?run=${run('bakipay')}&ref=${ref('kavita')}`);
  if (['768', '1440x900', '1440x626'].includes(size.name)) {
    await snap('stage-bakipay', '/stage');
    await snap('stage-ak', '/stage?tab=aajkikamai');
    await snap('stage-jod', '/stage?tab=jod');
    await snap('stage-result', '/stage?tab=result');
  }
  await ctx.close();
}
await browser.close();
stop();
writeFileSync(`${OUT}/overflow-report.json`, JSON.stringify(report, null, 2));
const bad = report.filter((r) => r.horizontalOverflowPx > 0);
console.log(`Captured ${report.length} screens into ${OUT}.`);
console.log(bad.length ? `Horizontal overflow on: ${bad.map((b) => `${b.size}/${b.screen} (+${b.horizontalOverflowPx}px)`).join(', ')}` : 'No horizontal overflow at any size.');
process.exit(bad.length ? 1 : 0);
