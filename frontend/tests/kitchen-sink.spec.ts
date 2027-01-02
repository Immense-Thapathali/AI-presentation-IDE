import { test, expect } from '@playwright/test'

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
  await expect(page.getByLabel('graphite slide title')).toHaveValue(
    'Electromagnetic Induction',
  )
})

test('welcome opens mock demo state', async ({ page }) => {
  await page.goto('/')
  await expect(
    page.getByRole('heading', { name: 'Your presentations' }),
  ).toBeVisible()
  await expect(page.getByText('Mock mode', { exact: true })).toBeVisible()
  await page.screenshot({
    path: test.info().outputPath('f1-welcome.png'),
    fullPage: true,
  })
  await page.getByRole('button', { name: /Open demo project/ }).click()
  await expect(page).toHaveURL(/\/workspace$/)
  await expect(page.getByText('Mock mode', { exact: true })).toBeVisible()
  await expect(page.locator('.studio-preview canvas')).toBeVisible()
})

test('created mock project survives navigation to the workspace', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByLabel('Title').fill('Fields and Waves')
  await page.getByText('More options').click()
  await page.getByLabel('New project path').fill('./fields-and-waves')
  await page.getByRole('button', { name: 'Create project' }).click()
  await expect(page).toHaveURL(/\/workspace$/)
  await expect(
    page.getByText('Fields and Waves', { exact: true }).first(),
  ).toBeVisible()
})
