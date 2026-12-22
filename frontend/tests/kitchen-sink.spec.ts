import { test, expect } from '@playwright/test'

test('workspace explicitly identifies mock mode', async ({ page }) => {
  await page.goto('/workspace')
  await expect(page.getByRole('status')).toContainText('MOCK API')
  await expect(
    page.getByRole('heading', { name: 'Electromagnetic Induction' }),
  ).toBeVisible()
  await expect(page.getByText('MOCK OUTPUT')).toBeVisible()
})

test('kitchen sink exposes primitives and states', async ({ page }) => {
  await page.goto('/kitchen-sink')
  await expect(
    page.getByRole('heading', { name: 'Kitchen sink' }),
  ).toBeVisible()
  await expect(
    page.getByText('MOCK MODE · No backend or rendering is connected'),
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Primary' }).first(),
  ).toBeVisible()
  await expect(page.getByLabel('dark slide title')).toHaveValue(
    'Electromagnetic Induction',
  )
})

test('captures F0 screenshots', async ({ page }) => {
  await page.goto('/workspace')
  await expect(page.getByText('MOCK OUTPUT')).toBeVisible()
  await page.screenshot({
    path: '../docs/progress/screens/f0-workspace.png',
    fullPage: true,
  })

  await page.goto('/kitchen-sink')
  await expect(
    page.getByRole('heading', { name: 'Kitchen sink' }),
  ).toBeVisible()
  await page.screenshot({
    path: '../docs/progress/screens/f0-kitchen-sink.png',
    fullPage: true,
  })
})

test('welcome opens mock demo state', async ({ page }) => {
  await page.goto('/')
  await expect(
    page.getByRole('heading', { name: /Open your lecture/ }),
  ).toBeVisible()
  await expect(page.getByText('MOCK MODE', { exact: true })).toBeVisible()
  await page.screenshot({
    path: '../docs/progress/screens/f1-welcome.png',
    fullPage: true,
  })
  await page.getByRole('button', { name: /Open demo project/ }).click()
  await expect(page).toHaveURL(/\/workspace$/)
  await expect(page.getByText('MOCK OUTPUT')).toBeVisible()
})

test('created mock project survives navigation to the workspace', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByLabel('Title').fill('Fields and Waves')
  await page.getByLabel('New project path').fill('./fields-and-waves')
  await page.getByRole('button', { name: 'Create project' }).click()
  await expect(page).toHaveURL(/\/workspace$/)
  await expect(
    page.getByText('Fields and Waves', { exact: true }).first(),
  ).toBeVisible()
})
