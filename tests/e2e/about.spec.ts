import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`${m.text()} @ ${m.location().url}`);
  });
  page.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
  return errors;
}

test.describe('Why Paisa Wapas (/about)', () => {
  for (const size of [
    { name: '390×844', width: 390, height: 844 },
    { name: '1440×626', width: 1440, height: 626 },
  ]) {
    test(`AB-01 /about at ${size.name}: loads clean, no overflow, video and proof present`, async ({ browser }) => {
      const ctx = await browser.newContext({ viewport: { width: size.width, height: size.height } });
      const page = await ctx.newPage();
      const errors = watchErrors(page);
      await page.goto('/about');
      await expect(page.getByRole('heading', { level: 1 })).toContainText('Built for the Paytm Build for India AI Hackathon finale by Team Akshar');
      // scroll through so every count-up and lazy part has run
      await page.evaluate(async () => {
        for (let y = 0; y < document.body.scrollHeight; y += 500) {
          window.scrollTo(0, y);
          await new Promise((r) => setTimeout(r, 60));
        }
        window.scrollTo(0, 0);
      });
      await page.waitForTimeout(1100);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);
      const video = page.locator('video');
      await expect(video).toHaveAttribute('src', '/paisa-wapas-demo.mp4');
      await expect(video.locator('track[kind="captions"]')).toHaveAttribute('src', '/paisa-wapas-demo.vtt');
      await expect(page.getByText('unit and API tests passing', { exact: true })).toBeVisible();
      await expect(page.getByText('receipt from 10 identical payments sent at once', { exact: true })).toBeVisible();
      await expect(page.getByRole('link', { name: /Source code/ })).toHaveAttribute('href', 'https://github.com/Mehulkarotra098/paisa-wapas');
      // the page never says "demo data" style words outside the honest Test mode line
      const body = (await page.locator('main').innerText()).toLowerCase();
      expect(body).not.toMatch(/synthetic|sample data|simulated|demo customer/);
      expect(errors).toEqual([]);
      await ctx.close();
    });
  }

  test('AB-02 /about passes axe, the demo button scrolls to the video, /why is the same page', async ({ page }) => {
    await page.goto('/about');
    await page.getByRole('heading', { level: 1 }).waitFor();
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    expect(r.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
    await page.getByRole('button', { name: 'Watch the 6-minute demo' }).click();
    await expect(page.locator('#demo-video')).toBeInViewport();
    await page.goto('/why');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Team Akshar');
  });

  test('AB-03 the landing page links to /about', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('link', { name: /Why Paisa Wapas/ }).first().click();
    await expect(page).toHaveURL(/\/about$/);
  });
});
