import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

const screenshotDirectory = fileURLToPath(new URL('../../docs/progress/screens/', import.meta.url));

test('presenter mode: pre-flight, present, navigate, blackout and exit', async ({ page }) => {
  await mkdir(screenshotDirectory, { recursive: true });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  await expect(page.getByRole('button', { name: /Magnetic flux/i })).toBeVisible();

  // The demo project has no built artifacts yet, so every slide should be flagged.
  await page.getByRole('button', { name: /Present/ }).click();
  const preflight = page.getByRole('dialog', { name: 'Pre-flight check' });
  await expect(preflight).toBeVisible();
  await expect(preflight.getByText('Electromagnetic Induction')).toBeVisible();
  await expect(preflight.getByText('Never built').first()).toBeVisible();
  await page.screenshot({ path: `${screenshotDirectory}/presenter-preflight.png` });

  const popupPromise = page.context().waitForEvent('page');
  await preflight.getByRole('button', { name: 'Start anyway' }).click();
  const presenterView = await popupPromise;
  await presenterView.waitForLoadState('domcontentloaded');

  await expect(page).toHaveURL(/\/present$/);
  await expect(page.getByText('1 / 6')).toBeVisible();
  await expect(page.locator('.presenter-hud-title')).toHaveText('Electromagnetic Induction');
  await page.screenshot({ path: `${screenshotDirectory}/presenter-stage.png` });

  await page.keyboard.press('ArrowRight');
  await expect(page.getByText('2 / 6')).toBeVisible();
  await expect(page.locator('.presenter-hud-title')).toHaveText('Magnetic Flux');

  await page.keyboard.press('b');
  await expect(page.locator('.presenter-blackout')).toBeVisible();
  await page.keyboard.press('b');
  await expect(page.locator('.presenter-blackout')).toHaveCount(0);

  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('button', { name: /Magnetic flux/i })).toBeVisible();

  await presenterView.close();
});
