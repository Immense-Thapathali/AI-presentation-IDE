import { expect, test } from '@playwright/test'
import { SETTINGS_STORAGE_KEY } from '../src/features/commands/settingsStore'

test('loads PDF.js in Slide view and defers the editor until Split', async ({
  page,
}) => {
  await page.addInitScript((key) => {
    localStorage.setItem(key, JSON.stringify({ view: 'preview' }))
  }, SETTINGS_STORAGE_KEY)
  const modules = new Set<string>()
  page.on('request', (request) => {
    modules.add(new URL(request.url()).pathname)
  })
  await page.goto('/')
  const demo = page.getByRole('button', { name: 'Open demo project' })
  await expect(demo).toBeVisible()
  await page.waitForLoadState('load')
  expect(modules.has('/src/components/Workspace.tsx')).toBe(false)
  expect(Array.from(modules).some((path) => path.includes('pdf.worker'))).toBe(
    false,
  )

  await demo.click()
  await expect(page.locator('.studio-preview canvas')).toBeVisible()
  const editorModule = '/src/features/source/SourceEditor.tsx'
  expect(modules.has(editorModule)).toBe(false)
  expect(Array.from(modules).some((path) => path.includes('pdf.worker'))).toBe(
    true,
  )
  await page.getByRole('radio', { name: 'Split', exact: true }).check()
  await expect(page.locator('.cm-content')).toBeVisible()
  expect(modules.has(editorModule)).toBe(true)
})

test('recovers from an invalid project path and offers a build for an empty preview', async ({
  page,
}, testInfo) => {
  await page.goto('/')
  await page.getByText('Open from a path').click()
  await page
    .getByRole('textbox', { name: 'Project path', exact: true })
    .fill(' ')
  await page.getByRole('button', { name: 'Open project', exact: true }).click()
  const alert = page.getByRole('alert')
  await expect(alert).toContainText('Project path is required.')
  if (process.env.F7_SCREENSHOT === '1') {
    await page.screenshot({ path: testInfo.outputPath('f7-open-error.png') })
  }
  await page.getByRole('button', { name: 'Open demo project' }).click()
  await expect(page).toHaveURL(/\/workspace$/)
  await expect(alert).toHaveCount(0)
  await page.getByRole('button', { name: /Faraday.s Law/ }).click()
  const preview = page.locator('.studio-preview')
  await expect(preview.getByText('Not built yet')).toBeVisible()
  await expect(
    preview.getByRole('button', { name: 'Build slide', exact: true }),
  ).toBeEnabled()
  if (process.env.F7_SCREENSHOT === '1') {
    await page.screenshot({ path: testInfo.outputPath('f7-empty-preview.png') })
  }
})

test('changes view from the palette and restores settings after reload', async ({
  page,
}, testInfo) => {
  await page.goto('/workspace')
  await page.getByRole('tab', { name: 'Help', exact: true }).click()
  const launcher = page.getByRole('button', { name: 'Search commands' })
  await launcher.click()
  const search = page.getByRole('combobox', { name: 'Search commands' })
  await expect(search).toBeFocused()
  await search.fill('view source')
  await search.press('Enter')
  const view = page.getByRole('radio', { name: 'Source' })
  await expect(view).toBeChecked()
  await expect(page.locator('.studio-preview')).toHaveCount(0)
  await expect(launcher).toBeFocused()

  await page.keyboard.press('ControlOrMeta+,')
  const dialog = page.getByRole('dialog', { name: 'Settings' })
  await dialog.getByRole('combobox', { name: 'Theme' }).selectOption('paper')
  await dialog.getByLabel('Editor font size').fill('18')
  if (process.env.F7_SCREENSHOT === '1') {
    await page.screenshot({ path: testInfo.outputPath('f7-settings.png') })
  }
  await dialog.getByLabel('Editor font size').press('Escape')
  await expect(launcher).toBeFocused()
  await page.reload()
  await expect(view).toBeChecked()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'paper')
  await expect(page.locator('.cm-editor')).toHaveCSS('font-size', '18px')
})

test('hides, reopens and resizes the console, remembering it across reloads', async ({
  page,
}) => {
  await page.goto('/workspace')
  const toggle = page.getByRole('button', { name: 'Console', exact: true })
  const splitter = page.getByRole('separator', { name: 'Resize console' })
  const consoleRegion = page.locator('.studio-console')
  await splitter.press('ArrowUp')
  const height = (await consoleRegion.boundingBox())!.height
  await toggle.click()
  await expect(consoleRegion).toHaveCount(0)
  await page.reload()
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await toggle.click()
  await expect(splitter).toBeVisible()
  await page.reload()
  await expect
    .poll(async () => (await consoleRegion.boundingBox())?.height)
    .toBeCloseTo(height, 0)

  await page.getByRole('tab', { name: 'Help', exact: true }).click()
  await page.getByRole('button', { name: 'Keyboard shortcuts' }).click()
  await expect(
    page.getByRole('dialog', { name: 'Keyboard shortcuts' }),
  ).toBeVisible()
})

test('remembers pane widths across reloads and ignores corrupt ones', async ({
  page,
}) => {
  await page.goto('/workspace')
  const slides = page.getByRole('separator', { name: 'Resize slides panel' })
  const preview = page.getByRole('separator', { name: 'Resize source panel' })
  const size = async (separator: typeof slides) =>
    Number(await separator.getAttribute('aria-valuenow'))
  await expect(slides).toBeVisible()
  const defaults = [await size(slides), await size(preview)]

  await slides.press('ArrowRight')
  await preview.press('ArrowLeft')
  const resized = [await size(slides), await size(preview)]
  expect(resized[0]).toBeGreaterThan(defaults[0])
  expect(resized[1]).not.toBe(defaults[1])

  await page.reload()
  await expect.poll(() => size(slides)).toBeCloseTo(resized[0], 0)
  await expect.poll(() => size(preview)).toBeCloseTo(resized[1], 0)

  const key = await page.evaluate(() =>
    Object.keys(localStorage).find((name) =>
      name.includes('slideforge.layout.panes'),
    )!,
  )
  for (const corrupt of [
    '{not json',
    '{"slides":-20,"main":60,"side":60}',
    '{"slides":50,"other":25,"side":25}',
  ]) {
    await page.evaluate(([name, value]) => localStorage.setItem(name, value), [
      key,
      corrupt,
    ] as const)
    await page.reload()
    await expect.poll(() => size(slides), corrupt).toBeCloseTo(defaults[0], 0)
    await expect.poll(() => size(preview), corrupt).toBeCloseTo(defaults[1], 0)
  }
})

test('returns focus to the palette launcher after a slide dialog', async ({
  page,
}) => {
  await page.goto('/workspace')
  await expect(
    page.getByRole('button', { name: 'New slide', exact: true }),
  ).toBeEnabled()
  await page.getByRole('tab', { name: 'Help', exact: true }).click()
  const launcher = page.getByRole('button', { name: 'Search commands' })
  await launcher.click()
  const search = page.getByRole('combobox', { name: 'Search commands' })
  await search.fill('new text slide')
  await search.press('Enter')
  const title = page
    .getByRole('dialog', { name: 'New text slide' })
    .getByRole('textbox', { name: 'Title' })
  await expect(title).toBeFocused()
  await title.press('Escape')
  await expect(launcher).toBeFocused()
})

test('shows presenter shortcuts and filters unavailable slides before presenting', async ({
  page,
}, testInfo) => {
  await page.goto('/workspace')
  await page.getByRole('button', { name: 'Present', exact: true }).focus()
  await page.keyboard.press('?')
  const help = page.getByRole('dialog', { name: 'Keyboard shortcuts' })
  await expect(
    help.getByText('Toggle laser pointer', { exact: true }),
  ).toBeVisible()
  await expect(help.getByText('Save the current file')).toBeVisible()
  if (process.env.F7_SCREENSHOT === '1') {
    await page.screenshot({ path: testInfo.outputPath('f7-shortcuts.png') })
  }
  await page.keyboard.press('Escape')
  await expect(help).toHaveCount(0)

  await page.getByRole('button', { name: 'Present', exact: true }).click()
  const preflight = page.getByRole('dialog', { name: 'Presentation preflight' })
  await expect(preflight.getByText('2 of 3 slides available')).toBeVisible()
  await expect(preflight.getByText('Never built')).toBeVisible()
  await page.keyboard.press('Control+k')
  await expect(preflight).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(1)
  await preflight.getByLabel('Slide depth').selectOption('core')
  await expect(preflight.getByText('2 of 2 slides available')).toBeVisible()
  await expect(preflight.getByText('Never built')).toHaveCount(0)
  if (process.env.F7_SCREENSHOT === '1') {
    await page.screenshot({ path: testInfo.outputPath('f7-preflight.png') })
  }
})
