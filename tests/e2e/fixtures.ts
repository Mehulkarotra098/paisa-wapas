import { expect, type BrowserContext, type Page, type TestInfo } from '@playwright/test';
import { mkdirSync } from 'node:fs';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Any = any;

export interface Stage {
  scenes: { scene: string; run: { id: string }; checkouts?: { ref: string; customerId: string }[] }[];
}

/** New presenter session in this browser context with a fresh stage (all five scene runs). */
export async function freshStage(ctx: BrowserContext) {
  const h = { 'x-pw-demo': '1' };
  await ctx.request.post('/api/demo/presenter', { headers: h, data: {} });
  const res = await ctx.request.post('/api/demo/stage', { headers: h, data: {} });
  expect(res.status()).toBe(201);
  const stage = (await res.json()) as Stage;
  const run = (k: string) => stage.scenes.find((s) => s.scene === k)!.run.id;
  const ref = (c: string) => stage.scenes.find((s) => s.scene === 'bakipay')!.checkouts!.find((x) => x.customerId === c)!.ref;
  return { stage, run, ref };
}

export async function api(ctx: BrowserContext, method: 'GET' | 'POST', path: string, data?: unknown): Promise<Any> {
  const res = method === 'GET' ? await ctx.request.get(`/api${path}`) : await ctx.request.post(`/api${path}`, { headers: { 'x-pw-demo': '1' }, data: data ?? {} });
  return res.json();
}

export async function shot(page: Page, info: TestInfo, name: string, fullPage = false) {
  mkdirSync('docs/screens', { recursive: true });
  await page.waitForTimeout(250); // let calm transitions settle
  await page.screenshot({ path: `docs/screens/${info.project.name}-${name}.png`, fullPage });
}

/** Text check that tolerates the visually hidden spoken amount. */
export async function seeMoney(page: Page, text: string) {
  await expect(page.getByText(text, { exact: true }).first()).toBeVisible();
}

/**
 * Navigate a page that may be behind another page of the same context. Headless Chromium does not render a page
 * that was opened behind another one, so its first effects (and its first data fetch) wait until it comes forward.
 */
export async function open(page: Page, url: string) {
  await page.bringToFront();
  await page.goto(url);
}
