import { test, expect } from '@playwright/test'

test('workspace explicitly identifies mock mode', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('status')).toContainText('MOCK API')
  await expect(page.getByRole('heading', { name: 'Electromagnetic Induction' })).toBeVisible()
  await expect(page.getByText('MOCK OUTPUT')).toBeVisible()
})

test('kitchen sink exposes primitives and states', async ({ page }) => {
  await page.goto('/kitchen-sink')
  await expect(page.getByRole('heading', { name: 'Kitchen sink' })).toBeVisible()
  await expect(page.getByRole('status')).toContainText('MOCK MODE')
  await expect(page.getByRole('button', { name: 'Primary action' })).toBeVisible()
  await expect(page.getByLabel('Slide title')).toHaveValue('Electromagnetic Induction')
})

test('captures F0 screenshots', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('MOCK OUTPUT')).toBeVisible()
  await page.screenshot({ path: '../docs/progress/screens/f0-workspace.png', fullPage: true })

  await page.goto('/kitchen-sink')
  await expect(page.getByRole('heading', { name: 'Kitchen sink' })).toBeVisible()
  await page.screenshot({ path: '../docs/progress/screens/f0-kitchen-sink.png', fullPage: true })
})
