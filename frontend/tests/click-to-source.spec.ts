import { test, expect } from '@playwright/test'

test('clicking a mock PDF preview explains that click-to-source is unavailable', async ({
  page,
}) => {
  await page.goto('/workspace')
  await page.getByRole('button', { name: /Magnetic Flux/ }).click()
  const preview = page.getByRole('img', { name: /Magnetic Flux.*, page/ })
  // The mock project may not have a saved build for this slide yet.
  const build = page.getByRole('button', { name: 'Build slide' })
  await expect
    .poll(async () => (await preview.isVisible()) || (await build.isVisible()))
    .toBe(true)
  if (!(await preview.isVisible())) {
    await build.click()
    await expect(preview).toBeVisible()
  }
  await preview.click()
  await expect(
    page.getByRole('status').filter({
      hasText: 'Click-to-source is unavailable for mock builds.',
    }),
  ).toBeVisible()
})
