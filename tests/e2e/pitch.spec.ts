import { expect, test } from '@playwright/test';

test.describe('Pitch deck', () => {
  test('loads, moves with the keyboard, deep-links by hash, and shows the live QR', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto('/pitchdeck');
    await expect(page.getByRole('heading', { name: 'Paisa Wapas', level: 1 })).toBeVisible();
    await expect(page.locator('.pd-slide')).toHaveAttribute('aria-label', '1 of 10: Paisa Wapas');
    await expect(page.locator('.pd-qr-code svg')).toBeVisible();
    await expect(page.getByRole('img', { name: 'QR code: https://paisa-wapas.vercel.app' })).toBeVisible();

    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/#2$/);
    await expect(page.locator('.pd-slide')).toHaveAttribute('aria-label', '2 of 10: The problem');

    await page.keyboard.press('End');
    await expect(page).toHaveURL(/#10$/);
    await page.keyboard.press('Home');
    await expect(page).toHaveURL(/#1$/);

    await page.goto('/pitch-deck#7');
    await expect(page.locator('.pd-slide')).toHaveAttribute('aria-label', '7 of 10: How it works');
    await page.getByRole('button', { name: 'Notes' }).click();
    await expect(page.getByRole('complementary', { name: 'Speaker notes' })).toContainText('No model output can change a number');

    await page.goto('/pitchdeck#4');
    await page.getByRole('button', { name: 'Next slide' }).click();
    await expect(page).toHaveURL(/#5$/);
    await expect(page.getByText('Sent, awaiting credit confirmation')).toBeVisible();

    // no sideways scroll at this size
    const overflow = await page.evaluate(() => {
      const r = document.querySelector('.pd-root')!;
      return r.scrollWidth > r.clientWidth + 1;
    });
    expect(overflow).toBe(false);
    expect(errors).toEqual([]);
  });
});
