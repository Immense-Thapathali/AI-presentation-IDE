import { expect, test, type Page } from '@playwright/test'

async function createInteractiveSlide(
  page: Page,
  title: string,
  source: string,
) {
  await page.goto('/workspace')
  await expect(page.getByText('MOCK API · NO REAL RENDER')).toBeVisible()
  await page.getByRole('button', { name: 'Canvas', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'New interactive slide' })
  await dialog.getByLabel('Title').fill(title)
  await dialog.getByRole('button', { name: 'Create' }).click()

  const id = `004-${title.toLowerCase().replaceAll(' ', '-')}`
  const directory = page.locator(`[data-path="slides/${id}"]`)
  await page.getByRole('tab', { name: 'Files' }).click()
  await directory.click()
  await page.locator(`[data-path="slides/${id}/slide.js"]`).click()
  const editor = page.getByRole('textbox', {
    name: `Source editor: slides/${id}/slide.js`,
  })
  await editor.fill(source)
  const save = page.getByRole('button', { name: 'Save', exact: true })
  await expect(save).toBeEnabled()
  await save.click()
  await expect(save).toBeDisabled()

  await page.getByRole('button', { name: 'Present', exact: true }).click()
  await page
    .getByRole('dialog', { name: 'Presentation preflight' })
    .getByRole('button', { name: 'Start presentation' })
    .click()
  await expect(page.getByRole('button', { name: 'Exit Esc' })).toBeVisible()
  await expect(page.getByText(/Slide 1 \/ \d+/)).toBeVisible()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByText(/Slide 2 \/ \d+/)).toBeVisible()
  return id
}

test('interactive slides run in an opaque sandbox with network blocked', async ({
  page,
}) => {
  const escapedRequests: string[] = []
  await page.route('https://interactive.example.test/**', async (route) => {
    escapedRequests.push(route.request().url())
    await route.fulfill({
      status: 200,
      headers: { 'access-control-allow-origin': '*' },
      body: 'network should have been blocked',
    })
  })

  const title = 'Isolation Check'
  await createInteractiveSlide(
    page,
    title,
    `if ('window' in self || 'document' in self || 'parent' in self || 'top' in self) {
  throw new Error('Main application access is available');
}
ctx.fillStyle = '#0088ff';
ctx.fillRect(0, 0, canvas.width, canvas.height);
fetch('https://interactive.example.test/probe').then(() => {
  throw new Error('NETWORK_ALLOWED');
}).catch((error) => {
  if (error.message === 'NETWORK_ALLOWED') throw error;
});`,
  )

  const frame = page.locator(`iframe[title="${title} interactive canvas"]`)
  await expect(frame).toHaveAttribute('sandbox', 'allow-scripts')
  await expect(frame).toHaveAttribute('data-ready', 'true')
  expect(
    await page.evaluate(() => {
      const current = document.querySelector('iframe')
      return current instanceof HTMLIFrameElement
        ? current.contentDocument
        : undefined
    }),
  ).toBeNull()
  await page.waitForTimeout(300)
  expect(escapedRequests).toEqual([])
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('an infinite slide cannot freeze navigation and can be reset', async ({
  page,
}) => {
  const title = 'Frozen Slide'
  await createInteractiveSlide(page, title, 'while (true) {}')
  const frame = page.locator(`iframe[title="${title} interactive canvas"]`)
  await expect(frame).toBeVisible()

  await page.keyboard.press('ArrowLeft')
  await expect(frame).toHaveCount(0)
  await page.keyboard.press('ArrowRight')
  await expect(
    page.getByRole('button', { name: 'Reset interactive slide' }),
  ).toBeVisible({ timeout: 7000 })

  await page.getByRole('button', { name: 'Reset interactive slide' }).click()
  await expect(frame).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page).toHaveURL(/\/workspace$/)
})

test('JavaScript errors appear in presentation and workspace diagnostics', async ({
  page,
}) => {
  const title = 'Error Slide'
  await createInteractiveSlide(
    page,
    title,
    "throw new Error('wave script failed');",
  )
  await expect(page.getByRole('alert')).toContainText('wave script failed')
  await page.keyboard.press('Escape')
  await expect(page).toHaveURL(/\/workspace$/)
  await page.getByRole('tab', { name: 'Problems' }).click()
  await expect(
    page.getByRole('button', { name: /wave script failed/ }),
  ).toBeVisible()
})
