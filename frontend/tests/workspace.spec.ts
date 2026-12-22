import { test, expect } from '@playwright/test'

test('adds, reorders, duplicates and deletes slides', async ({ page }) => {
  await page.goto('/')
  const items = page.getByRole('list').first().getByRole('listitem')
  await expect(items).toHaveCount(3)

  await page.getByLabel('New slide title').fill('Lenz Law')
  await page.getByRole('button', { name: 'Add slide' }).click()
  await expect(items).toHaveCount(4)
  await expect(items.nth(1)).toContainText('Lenz Law')

  await page.getByRole('button', { name: 'Move Lenz Law down' }).click()
  await expect(items.nth(2)).toContainText('Lenz Law')

  await page.getByRole('button', { name: 'Duplicate Lenz Law' }).click()
  await expect(items).toHaveCount(5)

  await page.getByRole('button', { name: 'Delete Lenz Law copy' }).click()
  await page.getByRole('button', { name: 'Confirm delete Lenz Law copy' }).click()
  await expect(items).toHaveCount(4)
})

test('rejects an empty slide title with a structured error', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Add slide' }).click()
  await expect(page.getByRole('alert')).toContainText('VALIDATION_ERROR')
})

test('edits source, marks stale, and runs a mock build that succeeds', async ({ page }) => {
  await page.goto('/')
  const editor = page.getByLabel(/Source \(LaTeX\)/)
  await expect(editor).toHaveValue(/titlepage/)
  await editor.fill('\\begin{frame}Edited\\end{frame}\n')
  await page.getByRole('button', { name: 'Save source' }).click()
  await expect(page.getByRole('button', { name: 'Save source' })).toBeDisabled()

  await page.getByRole('button', { name: 'Build slide (mock)' }).click()
  await expect(page.getByRole('list', { name: 'Jobs' })).toContainText('succeeded')
  await expect(page.getByText('No diagnostics.')).toBeVisible()
})

test('mock build reports a simulated diagnostic and failure', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel(/Source \(LaTeX\)/).fill('line one\nMOCK_ERROR here\n')
  await page.getByRole('button', { name: 'Save source' }).click()
  await page.getByRole('button', { name: 'Build slide (mock)' }).click()
  await expect(page.getByRole('list', { name: 'Diagnostics' })).toContainText('slides/001-title/slide.tex:2')
  await expect(page.getByRole('list', { name: 'Jobs' })).toContainText('failed')
  await expect(page.getByRole('list', { name: 'Diagnostics' })).toContainText('No real compiler ran')
})

test('a queued or running job can be cancelled', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Build all (mock)' }).click()
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByRole('list', { name: 'Jobs' })).toContainText('cancelled')
})

test('captures F1 screenshot', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Build slide (mock)' }).click()
  await expect(page.getByRole('list', { name: 'Jobs' })).toContainText('succeeded')
  await page.screenshot({ path: '../docs/progress/screens/f1-workspace.png', fullPage: true })
})
