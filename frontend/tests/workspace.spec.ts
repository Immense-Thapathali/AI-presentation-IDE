import { test, expect } from '@playwright/test'

test('loads the mock project into the F1 app shell', async ({ page }) => {
  await page.goto('/workspace')
  await expect(page.getByText('MOCK API · NO REAL RENDER')).toBeVisible()
  await expect(
    page.getByRole('listitem').filter({ hasText: 'Electromagnetic Induction' }),
  ).toHaveCount(1)
  await expect(
    page.getByRole('heading', { name: 'Electromagnetic Induction' }),
  ).toBeVisible()
  await expect(page.getByText('MOCK OUTPUT')).toBeVisible()
})

test('selects slides in the mock project', async ({ page }) => {
  await page.goto('/workspace')
  await page.getByRole('button', { name: /Magnetic Flux/ }).click()
  await expect(
    page.getByRole('heading', { name: 'Magnetic Flux' }),
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: /Magnetic Flux/ }),
  ).toHaveAttribute('aria-current', 'true')
})

test('exposes keyboard-resizable panel separators', async ({ page }) => {
  await page.goto('/workspace')
  await expect(
    page.getByRole('separator', { name: 'Resize slides panel' }),
  ).toBeVisible()
  await expect(
    page.getByRole('separator', { name: 'Resize preview panel' }),
  ).toBeVisible()
})

test('captures F1 workspace screenshot', async ({ page }) => {
  await page.goto('/workspace')
  await expect(page.getByText('MOCK OUTPUT')).toBeVisible()
  await page.screenshot({
    path: '../docs/progress/screens/f1-workspace.png',
    fullPage: true,
  })
})
