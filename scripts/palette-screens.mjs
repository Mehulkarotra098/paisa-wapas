// Theme QA (master §17.4): screenshots of the stage and core phone screens in palettes A / B / C at 390 and 1440,
// an axe colour-contrast scan of every page (iframes included), and a scan of app.css for green hues.
// Uses a separate web build (dist-palette) and port 4185 so it never collides with the main test run.
//   npx vite build --outDir ../dist-palette --emptyOutDir && node scripts/palette-screens.mjs
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, existsSync, writeFileSync, readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { chromiumPath } from './pw-browser.mjs';
import { resolve } from 'node:path';

const PORT = 4185;
const BASE = `http://127.0.0.1:${PORT}`;
const OUT = 'docs/screens/palettes';
const DB = 'data/palette.demo.db';
for (const f of [DB, `${DB}-wal`, `${DB}-shm`]) if (existsSync(f)) rmSync(f);
mkdirSync(OUT, { recursive: true });

const server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'dist/server/index.mjs'], {
  env: { ...process.env, PORT: String(PORT), PW_DB_PATH: DB, PW_PROVIDER_LATENCY_MS: '0', PW_WEB_DIST: resolve(process.env.PW_WEB_DIST ?? 'dist-palette') },
  stdio: 'ignore',
});
const stop = () => server.kill();
process.on('exit', stop);
for (let i = 0; i < 60; i++) {
  try {
    if ((await fetch(`${BASE}/api/health`)).ok) break;
  } catch {
    /* not yet */
  }
  await new Promise((r) => setTimeout(r, 250));
}

/* ---- green scan of the theme tokens ---- */
function hexToHsl(hex) {
  let h = hex.replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let hue;
  if (max === r) hue = ((g - b) / d + (g < b ? 6 : 0)) * 60;
  else if (max === g) hue = ((b - r) / d + 2) * 60;
  else hue = ((r - g) / d + 4) * 60;
  return { h: hue, s, l };
}
const css = readFileSync('web/src/styles/app.css', 'utf8');
const hexes = [...new Set(css.match(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b/g) ?? [])];
const greens = hexes.filter((x) => {
  const { h, s, l } = hexToHsl(x);
  return h >= 75 && h <= 165 && s > 0.2 && l > 0.1 && l < 0.92;
});

const SIZES = [
  { name: '390', width: 390, height: 844, mobile: true },
  { name: '1440', width: 1440, height: 900 },
];
const report = { greenHexesInAppCss: greens, hexesChecked: hexes.length, palettes: {} };
const browser = await chromium.launch({ executablePath: chromiumPath() });
for (const palette of ['a', 'b', 'c']) {
  report.palettes[palette] = [];
  for (const size of SIZES) {
    const ctx = await browser.newContext({ viewport: { width: size.width, height: size.height }, isMobile: !!size.mobile, hasTouch: !!size.mobile });
    await ctx.addInitScript((p) => {
      try {
        window.localStorage.setItem('pw-palette', p);
      } catch {
        /* ignore */
      }
    }, palette);
    const H = { 'x-pw-demo': '1' };
    const post = async (path, data = {}) => (await ctx.request.post(`${BASE}/api${path}`, { headers: H, data })).json();
    await post('/demo/presenter');
    const stage = await post('/demo/stage');
    const run = (k) => stage.scenes.find((s) => s.scene === k).run.id;
    const ref = (c) => stage.scenes.find((s) => s.scene === 'bakipay').checkouts.find((x) => x.customerId === c).ref;
    // Ramesh pays so the stage shows a completed BakiPay state
    const q = await post(`/runs/${run('bakipay')}/bakipay/quotes`, { checkoutRef: ref('ramesh'), choice: 'FULL' });
    await post(`/runs/${run('bakipay')}/bakipay/payments/confirm`, { quoteId: q.quote.id, quoteVersion: q.quote.quoteVersion, idempotencyKey: `palette-${palette}-${size.name}-ramesh`, confirmation: 'approve' });
    // Sunita's open cash claim gives the merchant view a held state to check
    await post(`/runs/${run('bakipay')}/bakipay/disputes`, { checkoutRef: ref('sunita'), amountPaise: 50000, claimedDate: 'Tuesday', note: 'cash' });
    const jn = run('jod-normal');
    const c1 = await post(`/runs/${jn}/jod/cases`, { fy: '2025-26' });
    const cid = c1.taxCase.id;
    await post(`/runs/${jn}/jod/cases/${cid}/import`, { sampleSet: 'complete' });

    const page = await ctx.newPage();
    const pages = [
      ['stage-bakipay', '/stage'],
      ['stage-ak', '/stage?tab=aajkikamai&case=exception'],
      ['stage-jod', '/stage?tab=jod'],
      ['stage-result', '/stage?tab=result'],
      ['checkout', `/bakipay/checkout/${ref('ramesh')}`],
      ['checkout-sunita', `/bakipay/checkout/${ref('sunita')}`],
      ['merchant', `/bakipay/merchant?run=${run('bakipay')}`],
      ['ak-reversed', `/aajkikamai?run=${run('ak-reversed')}`],
      ['jod-review', `/jod/review/${cid}?run=${jn}`],
    ];
    for (const [name, path] of pages) {
      await page.goto(BASE + path);
      await page.locator('h1').first().waitFor({ state: 'attached' });
      await page.waitForTimeout(name.startsWith('stage') ? 1800 : 900);
      const applied = await page.evaluate(() => document.documentElement.dataset.palette);
      const file = `${OUT}/${palette}-${size.name}-${name}.png`;
      await page.screenshot({ path: file, fullPage: !name.startsWith('stage') && size.name === '390' });
      const axe = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
      const violations = axe.violations.flatMap((v) =>
        v.nodes.map((n) => ({ target: n.target.join(' '), summary: (n.failureSummary ?? '').replace(/\s+/g, ' ').slice(0, 240), html: n.html.slice(0, 140) })),
      );
      report.palettes[palette].push({ size: size.name, screen: name, appliedPalette: applied, file, contrastViolations: violations });
    }
    await ctx.close();
  }
}
await browser.close();
stop();
writeFileSync(`${OUT}/contrast-report.json`, JSON.stringify(report, null, 2));
for (const p of ['a', 'b', 'c']) {
  const n = report.palettes[p].reduce((k, x) => k + x.contrastViolations.length, 0);
  const wrong = report.palettes[p].filter((x) => x.appliedPalette !== p).length;
  console.log(`palette ${p}: ${n} contrast violations; ${wrong} pages without the palette applied`);
}
console.log(`green hexes in app.css: ${greens.length ? greens.join(', ') : 'none'} (${hexes.length} hex values checked)`);
process.exit(0);
