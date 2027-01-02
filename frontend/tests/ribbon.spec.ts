import { expect, test, type Page } from '@playwright/test'

async function openWorkspace(page: Page) {
  await page.goto('/workspace')
  await expect(page.locator('.source-slide')).toHaveCount(3)
}
const button = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true })

test('ribbon tabs work from the keyboard and the collapsed state persists', async ({
  page,
}) => {
  await openWorkspace(page)
  const ribbon = page.getByRole('tablist', { name: 'Ribbon' })
  const tab = (name: string) => ribbon.getByRole('tab', { name, exact: true })
  await tab('Home').focus()
  await page.keyboard.press('ArrowRight')
  await expect(tab('Insert')).toBeFocused()
  await expect(page.getByRole('tabpanel', { name: 'Insert' })).toBeVisible()
  await page.keyboard.press('End')
  await expect(tab('Help')).toBeFocused()
  await expect(button(page, 'Keyboard shortcuts')).toBeVisible()

  await page.keyboard.press('Control+F1')
  await expect(page.locator('.ribbon-panel')).toHaveCount(0)
  await page.reload()
  await expect(button(page, 'Expand ribbon')).toBeVisible()
  await expect(page.locator('.ribbon-panel')).toHaveCount(0)
  await tab('View').click()
  await expect(page.getByRole('tabpanel', { name: 'View' })).toBeVisible()
})

test('the File view lists real actions and returns focus', async ({ page }) => {
  await openWorkspace(page)
  const trigger = button(page, 'File')
  await trigger.click()
  const file = page.getByRole('dialog', { name: 'File' })
  await expect(file).toContainText('pdfLaTeX')
  await expect(file.getByRole('button', { name: 'Open .pos' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(file).toBeHidden()
  await expect(trigger).toBeFocused()

  await trigger.click()
  await file.getByRole('button', { name: 'Export PDF' }).click()
  await expect(file).toBeHidden()
  await expect(page.getByRole('dialog', { name: /Export/ })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
})

test('the slide menu opens by pointer and keyboard and edits the deck', async ({
  page,
}) => {
  await openWorkspace(page)
  const slides = page.locator('.source-slide')
  await slides.nth(1).click({ button: 'right' })
  const menu = page.getByRole('menu', { name: 'Actions for Magnetic Flux' })
  await expect(slides.nth(1)).toHaveAttribute('aria-current', 'true')
  await menu.getByRole('menuitem', { name: 'Duplicate slide' }).click()
  await expect(slides).toHaveCount(4)

  await slides.nth(1).focus()
  await page.keyboard.press('Shift+F10')
  await expect(
    menu.getByRole('menuitem', { name: 'New slide after this' }),
  ).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await expect(slides.nth(1)).toBeFocused()

  await page.keyboard.press('Shift+F10')
  await menu.getByRole('menuitem', { name: 'Move up' }).click()
  await expect(slides.first()).toContainText('Magnetic Flux')
  await expect(slides.first()).toBeFocused()
})

test('moving a slide past its section edge changes its section', async ({
  page,
}) => {
  await openWorkspace(page)
  await page.getByRole('tab', { name: 'Insert', exact: true }).click()
  await button(page, 'Section').click()
  const dialog = page.getByRole('dialog', { name: 'New section' })
  await dialog.getByRole('textbox', { name: 'Title' }).fill('Results')
  await dialog.getByRole('button', { name: 'Create' }).click()
  const section = page.locator('.source-section')
  await expect(section).toBeVisible()

  const last = page.getByRole('button', { name: /Faraday/ })
  await last.focus()
  await page.keyboard.press('Alt+ArrowDown')
  await expect(section.locator('.source-slide')).toHaveCount(1)
  await expect(section.getByRole('button', { name: /Faraday/ })).toBeFocused()
  await page.keyboard.press('Alt+ArrowUp')
  await expect(section.locator('.source-slide')).toHaveCount(0)
  await expect(last).toBeFocused()
})

test('speaker notes stay with their slide', async ({ page }) => {
  await openWorkspace(page)
  const notes = page.getByRole('textbox', { name: 'Speaker notes' })
  const slides = page.locator('.source-slide')
  await slides.first().click()
  const original = await notes.inputValue()
  await notes.fill('Open with the coil demo')
  await expect(page.locator('.topbar')).toContainText('Unsaved changes')
  await expect(page.locator('.topbar')).toContainText('Saved')
  await slides.nth(1).click()
  await expect(notes).not.toHaveValue('Open with the coil demo')
  await slides.first().click()
  await expect(notes).toHaveValue('Open with the coil demo')
  await notes.fill(original)

  await button(page, 'Notes').click()
  await expect(notes).toHaveCount(0)
})

test('zoom, undo and slide position reflect the open slide', async ({
  page,
}) => {
  await openWorkspace(page)
  await page.locator('.source-slide').nth(1).click()
  await expect(page.locator('.instrument-statusbar')).toContainText(
    'Slide 2 of 3',
  )
  const canvas = page.locator('.studio-preview canvas')
  await expect(canvas).toBeVisible()
  const fitted = (await canvas.boundingBox())!.width
  await page.getByRole('slider', { name: 'Zoom' }).fill('200')
  await expect
    .poll(async () => (await canvas.boundingBox())!.width)
    .toBeGreaterThan(fitted * 1.8)
  await button(page, 'Fit slide, zoom is 200%').click()
  await expect
    .poll(async () => (await canvas.boundingBox())!.width)
    .toBeCloseTo(fitted, 0)

  const undo = button(page, 'Undo source edit')
  await expect(undo).toBeDisabled()
  const editor = page.locator('.cm-content')
  await editor.press('ControlOrMeta+End')
  await page.keyboard.insertText('% added')
  await undo.click()
  await expect(editor).not.toContainText('% added')
  await button(page, 'Redo source edit').click()
  await expect(editor).toContainText('% added')

  await page.getByRole('radio', { name: 'Source', exact: true }).check()
  await undo.click()
  await expect(editor).not.toContainText('% added')
})

test('an interactive slide is shown as live and offers no build', async ({
  page,
}) => {
  await openWorkspace(page)
  await page.getByRole('tab', { name: 'Insert' }).click()
  await button(page, 'Interactive').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox').fill('Coil explorer')
  await dialog.getByRole('button', { name: 'Create' }).click()
  const row = page.getByRole('button', { name: /slide Coil explorer/ })
  await expect(row).toContainText('Live')
  await expect(page.locator('.studio-preview')).toContainText('needs no build')
  await page.getByRole('tab', { name: 'Home' }).click()
  await expect(button(page, 'Build slide')).toHaveCount(1)
  await expect(button(page, 'Build slide')).toBeDisabled()
  await row.click({ button: 'right' })
  await expect(
    page.getByRole('menuitem', { name: /Build slide/ }),
  ).toBeDisabled()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+Enter')
  await expect(
    page
      .locator('.toast')
      .getByText('Interactive slides run live and need no build.'),
  ).toBeVisible()
})

test('the slide show starts from the beginning or the current slide', async ({
  page,
}, testInfo) => {
  await openWorkspace(page)
  const preflight = page.getByRole('dialog', { name: 'Presentation preflight' })
  const ribbon = page.getByRole('tablist', { name: 'Ribbon' })
  await ribbon.getByRole('tab', { name: 'Slide Show' }).click()
  await page.locator('.source-slide').nth(1).click()

  await button(page, 'From beginning').click()
  await expect(preflight.getByText('2 of 3 slides available')).toBeVisible()
  await expect(preflight.getByText(/Starts at/)).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(preflight).toHaveCount(0)

  await button(page, 'From current slide').click()
  await expect(preflight.getByText('Starts at “Magnetic Flux”.')).toBeVisible()
  await page.keyboard.press('Escape')

  await page.locator('.source-slide').nth(2).click()
  await button(page, 'From current slide').click()
  await expect(
    preflight.getByText(/has no output to show\. Starts at “Magnetic Flux”/),
  ).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('start-from-current.png') })
  await preflight.getByLabel('Start in fullscreen').uncheck()
  await preflight.getByRole('button', { name: 'Start presentation' }).click()
  await expect(page).toHaveURL(/\/present$/)
  await expect(page.locator('.presenter-shell')).toContainText('2 / 2')
})

test('F5 opens the slide show from the editor and never reloads the workspace', async ({
  page,
}) => {
  await openWorkspace(page)
  await page.evaluate(() => {
    ;(window as unknown as { kept: boolean }).kept = true
  })
  const preflight = page.getByRole('dialog', { name: 'Presentation preflight' })
  await page.locator('.source-slide').nth(1).click()
  await page.locator('.cm-content').click()
  await page.keyboard.type('% unsaved ')

  await page.keyboard.press('Shift+F5')
  await expect(preflight.getByText('Starts at “Magnetic Flux”.')).toBeVisible()
  await page.keyboard.press('F5')
  await expect(preflight).toBeVisible()
  await page.keyboard.press('Escape')

  await page.keyboard.press('F5')
  await expect(preflight).toBeVisible()
  await expect(preflight.getByText(/Starts at/)).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.locator('.cm-content')).toContainText('% unsaved')
  expect(
    await page.evaluate(() => (window as unknown as { kept?: boolean }).kept),
  ).toBe(true)

  await page.locator('.source-slide').first().focus()
  await page.keyboard.press('?')
  const help = page.getByRole('dialog', { name: 'Keyboard shortcuts' })
  await expect(help.getByText('Shift+F5')).toBeVisible()
})
