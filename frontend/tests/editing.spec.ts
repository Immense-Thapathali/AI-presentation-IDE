import { test, expect, type Page } from '@playwright/test'

// A new user: none of the stored preferences the other specs start with.
test.use({ storageState: { cookies: [], origins: [] } })

async function openWorkspace(page: Page) {
  await page.goto('/workspace')
  await expect(page.getByText('Mock mode', { exact: true })).toBeVisible()
  await expect(page.locator('.source-slide').first()).toBeVisible()
}

const titles = (page: Page) => page.locator('.source-slide-title')
const rows = (page: Page) => page.locator('.source-slide')

test('opens a normal project in the simple editor', async ({ page }) => {
  await openWorkspace(page)
  const inspector = page.getByRole('region', { name: 'Slide inspector' })
  await expect(inspector).toHaveCount(0)
  await expect(page.getByRole('tab', { name: 'Files' })).toBeHidden()
  await expect(page.locator('.studio-console')).toHaveCount(0)
  await expect(
    page.getByRole('textbox', { name: /Source editor/ }),
  ).toHaveCount(0)

  await page.getByRole('button', { name: 'Edit source', exact: true }).click()
  await expect(
    page.getByRole('textbox', { name: /Source editor/ }),
  ).toBeVisible()
})

test('fits the slide to the window and edits its text on click', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openWorkspace(page)
  const sheet = page.locator('.studio-preview .pdf-page').first()
  await expect(sheet).toBeVisible()
  const width = async () => (await sheet.boundingBox())!.width
  await expect.poll(width).toBeGreaterThan(1080)

  await sheet.click({ position: { x: 300, y: 200 } })
  await expect(
    page.getByRole('region', { name: 'Slide inspector' }),
  ).toBeVisible()
  await expect.poll(width).toBeLessThan(1000)
  await page.getByRole('button', { name: 'Edit text', exact: true }).click()
  await expect.poll(width).toBeGreaterThan(1080)
})

test('keeps the assistant open when the slide is clicked', async ({ page }) => {
  await openWorkspace(page)
  await page.getByRole('button', { name: 'AI assistant', exact: true }).click()
  const ai = page.getByRole('complementary', { name: 'AI assistant' })
  await expect(ai).toBeVisible()
  await page.locator('.studio-preview .pdf-page').first().click()
  await expect(ai).toBeVisible()
  await expect(
    page.getByRole('region', { name: 'Slide inspector' }),
  ).toHaveCount(0)
})

test('keeps keyboard focus when the Files list closes', async ({ page }) => {
  await openWorkspace(page)
  await page.getByRole('tab', { name: 'View', exact: true }).click()
  await page.getByRole('button', { name: 'Project files', exact: true }).click()
  await page.getByRole('tab', { name: 'Files', exact: true }).focus()
  await page.keyboard.press('ArrowLeft')
  await expect(rows(page).first()).toBeFocused()
})

test('selects several slides and undoes bulk changes from the keyboard', async ({
  page,
}) => {
  await openWorkspace(page)
  await page.getByRole('button', { name: 'Edit text', exact: true }).click()
  const count = await rows(page).count()
  const original = await titles(page).allTextContents()

  await rows(page).nth(0).click()
  await rows(page)
    .nth(1)
    .click({ modifiers: ['Shift'] })
  await expect(
    page.getByRole('heading', { name: '2 slides selected' }),
  ).toBeVisible()

  await page.keyboard.press('ControlOrMeta+d')
  await expect(rows(page)).toHaveCount(count + 2)
  await page.keyboard.press('ControlOrMeta+z')
  await expect(rows(page)).toHaveCount(count)

  await rows(page).nth(0).click()
  await page.keyboard.press('ControlOrMeta+a')
  await expect(
    page.getByRole('heading', { name: `${count} slides selected` }),
  ).toBeVisible()
  await page.keyboard.press('Escape')

  await rows(page).nth(1).click()
  await page.keyboard.press('Delete')
  await page
    .getByRole('dialog', { name: 'Delete slide' })
    .getByRole('button', { name: 'Delete' })
    .click()
  await expect(rows(page)).toHaveCount(count - 1)
  await page.keyboard.press('ControlOrMeta+z')
  await expect(titles(page)).toHaveText(original)
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await expect(rows(page)).toHaveCount(count - 1)
})

test('does not undo a layout change over later source edits', async ({
  page,
}) => {
  await openWorkspace(page)
  await rows(page).nth(0).click()
  await page.getByRole('button', { name: 'Change layout' }).click()
  const dialog = page.getByRole('dialog', { name: 'Change layout' })
  await dialog.getByRole('radio', { name: 'Two columns' }).check()
  await dialog.getByRole('button', { name: 'Apply layout' }).click()

  await page.getByRole('button', { name: 'Edit source', exact: true }).click()
  const editor = page.getByRole('textbox', { name: /Source editor/ })
  await editor.click()
  await page.keyboard.type('% mine')
  await page.keyboard.press('ControlOrMeta+s')
  await expect(editor).toContainText('% mine')

  await rows(page).nth(0).click()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(
    page.getByText(/was edited after the layout change/),
  ).toBeVisible()
  await expect(editor).toContainText('% mine')
})

test('hides panels, remembers that, and still opens slide dialogs', async ({
  page,
}) => {
  await openWorkspace(page)
  await page.getByRole('button', { name: 'Edit text', exact: true }).click()
  await page.getByRole('tab', { name: 'View', exact: true }).click()
  await page.getByRole('button', { name: 'Slide panel' }).click()
  await page.getByRole('button', { name: 'Text panel' }).click()
  const explorer = page.getByRole('complementary', { name: 'Explorer' })
  const inspector = page.getByRole('region', { name: 'Slide inspector' })
  await expect(explorer).toBeHidden()
  await expect(inspector).toHaveCount(0)

  await page.reload()
  await expect(inspector).toHaveCount(0)
  await page.getByRole('tab', { name: 'Home', exact: true }).click()
  await page.getByRole('button', { name: 'New slide', exact: true }).click()
  await expect(
    page.getByRole('dialog', { name: 'New text slide' }),
  ).toBeVisible()
})

test('switches slides by title and leaves typing alone', async ({ page }) => {
  await openWorkspace(page)
  await page.keyboard.press('ControlOrMeta+p')
  const switcher = page.getByRole('combobox', { name: 'Go to slide' })
  await switcher.fill('faraday')
  await switcher.press('Enter')
  await expect(page.locator('.source-slide[aria-current]')).toContainText(
    'Faraday',
  )

  await page.getByRole('button', { name: 'Edit text', exact: true }).click()
  const title = page.getByRole('textbox', { name: 'Title' })
  await title.focus()
  await title.press('End')
  await title.press('Delete')
  await title.press('PageUp')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('.source-slide[aria-current]')).toContainText(
    'Faraday',
  )

  await title.fill('Induction')
  await title.press('Enter')
  await expect(page.locator('.source-slide[aria-current]')).toContainText(
    'Induction',
  )
})

test('toggles slide numbers from the palette, including on a blank slide', async ({
  page,
}) => {
  await openWorkspace(page)
  await page.getByRole('button', { name: 'New slide' }).first().click()
  await page.getByRole('radio', { name: 'Blank' }).check()
  await page
    .getByRole('dialog')
    .getByRole('textbox', { name: 'Title' })
    .fill('Blank')
  await page.getByRole('dialog').getByRole('button', { name: 'Create' }).click()
  await expect(page.locator('.source-slide[aria-current]')).toContainText(
    'Blank',
  )
  await page.keyboard.press('ControlOrMeta+Enter')

  const run = async (title: string) => {
    await page.keyboard.press('ControlOrMeta+k')
    await page.getByRole('combobox', { name: 'Search commands' }).fill(title)
    await page.keyboard.press('Enter')
  }
  const number = page.getByRole('img', { name: /^Slide number/ }).first()
  await run('Show slide numbers')
  await expect(number).toBeVisible()
  await run('Hide slide numbers')
  await expect(number).toHaveCount(0)
})

test('edits slide text without the source editor', async ({ page }) => {
  await openWorkspace(page)
  await page.getByRole('button', { name: 'Edit text', exact: true }).click()
  const inspector = page.getByRole('region', { name: 'Slide inspector' })
  await inspector.getByRole('button', { name: 'Add bullets' }).click()
  const first = inspector.getByRole('textbox', { name: 'Bullet 1' })
  await expect(first).toBeFocused()
  await page.keyboard.type('Costs 50% & more')
  await page.keyboard.press('ControlOrMeta+b')
  await expect(
    inspector.getByRole('button', { name: 'Bold', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true')

  await page.keyboard.press('Enter')
  const second = inspector.getByRole('textbox', { name: 'Bullet 2' })
  await expect(second).toBeFocused()
  await page.keyboard.type('Half typed')
  await page.getByRole('button', { name: 'Undo: Edit slide text' }).click()
  await expect(second).toHaveValue('New point')
  await page.getByRole('button', { name: 'Redo: Edit slide text' }).click()
  await expect(second).toHaveValue('Half typed')

  // Words still being typed survive a shortcut that closes the panel.
  await second.fill('Kept')
  await page.keyboard.press('ControlOrMeta+j')
  await expect(inspector).toHaveCount(0)
  await page.getByRole('button', { name: 'AI assistant', exact: true }).click()
  await expect(second).toHaveValue('Kept')

  await page.getByRole('button', { name: 'Edit source', exact: true }).click()
  const editor = page.getByRole('textbox', { name: /Source editor/ })
  await expect(editor).toContainText(String.raw`\textbf{Costs 50\% \& more}`)
  await expect(editor).toContainText(String.raw`\item Kept`)
})

test('renames the heading together with the slide, and undoes both', async ({
  page,
}) => {
  await openWorkspace(page)
  await rows(page).nth(1).click()
  const original = (await titles(page).nth(1).textContent())!
  await page.getByRole('button', { name: 'Edit text', exact: true }).click()
  const inspector = page.getByRole('region', { name: 'Slide inspector' })
  const title = inspector.getByRole('textbox', { name: 'Title' })
  await title.fill('Renamed')
  await title.press('Enter')
  await expect(titles(page).nth(1)).toHaveText('Renamed')
  await page.getByRole('button', { name: 'Undo: Edit slide details' }).click()
  await expect(titles(page).nth(1)).toHaveText(original)
  await page.getByRole('button', { name: 'Redo: Edit slide details' }).click()
  await expect(titles(page).nth(1)).toHaveText('Renamed')
  await page.getByRole('button', { name: 'Edit source', exact: true }).click()
  await expect(
    page.getByRole('textbox', { name: /Source editor/ }),
  ).toContainText('{Renamed}')
})

test('exports every selected slide', async ({ page }) => {
  await openWorkspace(page)
  await rows(page).nth(0).click()
  await rows(page)
    .nth(1)
    .click({ modifiers: ['Shift'] })
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Export PDF' })
  await dialog.getByRole('radio', { name: /Selected slides/ }).check()
  await expect(dialog.getByText('2 slides, in deck order.')).toBeVisible()
  await dialog.getByRole('button', { name: 'Export PDF' }).click()
  await expect(dialog.getByText(/Mock handout ready/)).toBeVisible()
})

test('refuses to export while slide text cannot be saved', async ({ page }) => {
  await openWorkspace(page)
  await page.getByRole('button', { name: 'Edit text', exact: true }).click()
  const inspector = page.getByRole('region', { name: 'Slide inspector' })
  await inspector.getByRole('button', { name: 'Add bullets' }).click()
  await inspector.getByRole('textbox', { name: 'Bullet 1' }).fill('')
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Export PDF' })
  await dialog.getByRole('button', { name: 'Export PDF' }).click()
  await expect(
    dialog.getByText(/Some slide text could not be saved/),
  ).toBeVisible()
  await expect(dialog.getByText(/Mock handout ready/)).toHaveCount(0)
})
