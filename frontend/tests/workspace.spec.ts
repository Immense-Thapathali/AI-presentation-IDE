import { test, expect, type Locator, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'

async function openWorkspace(page: Page) {
  await page.goto('/workspace')
  await expect(page.getByText('Mock mode', { exact: true })).toBeVisible()
  await expect(
    page.getByRole('button', { name: /slide Magnetic Flux/ }),
  ).toBeVisible()
}

async function dragBetween(page: Page, source: Locator, target: Locator) {
  const dataTransfer = await page.evaluateHandle(() => new DataTransfer())
  await source.dispatchEvent('dragstart', { dataTransfer })
  await target.dispatchEvent('dragover', { dataTransfer })
  await target.dispatchEvent('drop', { dataTransfer })
}

test('opens a mock project search match at the correct line and column using the keyboard', async ({
  page,
}) => {
  await openWorkspace(page)
  await page.keyboard.press('ControlOrMeta+Shift+f')
  const search = page.getByRole('searchbox', {
    name: 'Search saved project text',
  })
  await expect(search).toBeFocused()
  await search.fill('BA\\cos')
  await search.press('Enter')
  const result = page.getByRole('button', { name: /slide\.tex:2:9/ })
  await expect(result).toBeVisible()
  await search.press('ArrowDown')
  await expect(result).toBeFocused()
  await result.press('Enter')
  await expect(
    page.getByRole('dialog', { name: 'Search project' }),
  ).toBeHidden()

  const editor = page.getByRole('textbox', {
    name: /Source editor: .*002-magnetic-flux\/slide\.tex/,
  })
  await expect(editor).toBeFocused()
  await expect(editor.locator('.cm-activeLine')).toHaveText(
    '$\\Phi = BA\\cos\\theta$',
  )
  await expect
    .poll(() =>
      editor.evaluate((element) => {
        const selection = element.ownerDocument.getSelection()
        const range = selection?.getRangeAt(0).cloneRange()
        const line = element.querySelector('.cm-activeLine')
        if (!range || !line?.contains(range.startContainer)) return null
        range.setStart(line, 0)
        return range.toString().length
      }),
    )
    .toBe(8)
})

test('finds and replaces in the active file and completes a Beamer command', async ({
  page,
}) => {
  await openWorkspace(page)
  const editor = page.getByRole('textbox', {
    name: 'Source editor: slides/001-title/slide.tex',
  })
  await editor.click()
  await editor.press('ControlOrMeta+f')
  const find = page.getByRole('textbox', { name: 'Find', exact: true })
  await expect(find).toBeFocused()
  await find.fill('titlepage')
  await page
    .getByRole('textbox', { name: 'Replace', exact: true })
    .fill('frametitle')
  await page
    .getByRole('button', { name: 'replace all', exact: true })
    .press('Enter')
  await expect(editor).toContainText('\\frametitle')
  await find.press('Escape')
  await expect(find).toBeHidden()

  await editor.fill('\\fra')
  await editor.press('Control+Space')
  await expect(
    page.getByRole('option', { name: '\\frac', exact: true }),
  ).toBeVisible()
})

test('renders built mock PDF and exposes keyboard-resizable panels at 1100px', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1100, height: 760 })
  await openWorkspace(page)
  await expect(page.locator('.studio-preview canvas')).toBeVisible()
  const separator = page.getByRole('separator', { name: 'Resize slides panel' })
  await separator.focus()
  const before = await separator.getAttribute('aria-valuenow')
  await separator.press('ArrowRight')
  await expect(separator).not.toHaveAttribute('aria-valuenow', before ?? '')
  await expect(
    page.getByRole('button', { name: 'Present', exact: true }),
  ).toBeInViewport()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    1100,
  )
  await page.screenshot({ path: test.info().outputPath('f2-workspace.png') })
})

test('keeps workspace actions and split navigation reachable at 850px', async ({
  page,
}) => {
  await page.setViewportSize({ width: 850, height: 760 })
  await openWorkspace(page)

  const controls = page.getByRole('navigation', { name: 'Workspace controls' })
  for (const name of ['Build slide', 'Build all', 'Export', 'Present']) {
    await expect(
      controls.getByRole('button', { name, exact: true }),
    ).toBeInViewport({ ratio: 1 })
  }
  const viewPreset = page.getByRole('radiogroup', { name: 'View preset' })
  await expect(viewPreset).toBeInViewport({ ratio: 1 })
  await expect(
    page.getByRole('button', { name: 'Present', exact: true }),
  ).toBeEnabled()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    850,
  )
  const workspaceWidth = await page
    .locator('.studio-workspace')
    .evaluate((element) => ({
      client: element.clientWidth,
      scroll: element.scrollWidth,
    }))
  expect(workspaceWidth.scroll).toBeLessThanOrEqual(workspaceWidth.client)

  await viewPreset.getByRole('radio', { name: 'Source' }).check()
  await expect(page.locator('.cm-content')).toBeVisible()
  await viewPreset.getByRole('radio', { name: 'Split', exact: true }).check()
  const separator = page.getByRole('separator', { name: 'Resize slides panel' })
  await separator.focus()
  const before = await separator.getAttribute('aria-valuenow')
  await separator.press('ArrowRight')
  await expect(separator).not.toHaveAttribute('aria-valuenow', before ?? '')
})

test('opens a nested file, saves a change and jumps to its mock diagnostic', async ({
  page,
}) => {
  await openWorkspace(page)
  await page.getByRole('button', { name: /slide Magnetic Flux/ }).click()
  await page.getByRole('tab', { name: 'Files' }).click()
  await expect(page.getByRole('tree')).toBeVisible()
  const editor = page.locator('.cm-content')
  await expect(editor).toHaveAttribute(
    'aria-label',
    /002-magnetic-flux\/slide.tex/,
  )
  await page.getByRole('checkbox', { name: 'Autosave' }).uncheck()
  await editor.fill('safe text\nMOCK_ERROR\n')
  await expect(
    page.getByRole('button', { name: 'Save', exact: true }),
  ).toBeEnabled()
  await editor.press('Control+s')
  await expect(
    page.getByRole('button', { name: 'Save', exact: true }),
  ).toBeDisabled()
  await editor.press('Control+Enter')
  // A failed build opens the console on its diagnostics.
  await expect(page.getByRole('tab', { name: 'Problems' })).toHaveAttribute(
    'aria-selected',
    'true',
  )
  await page.getByRole('button', { name: /MOCK_ERROR/ }).click()
  await expect(editor).toBeFocused()
  await expect(page.getByLabel('error on this line').first()).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('f3-problems.png') })
})

test('creates and reorders a slide from the explorer', async ({ page }) => {
  await openWorkspace(page)
  await page.getByRole('button', { name: 'New slide', exact: true }).click()
  await page.getByRole('dialog').getByRole('textbox').fill('A new example')
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Create', exact: true })
    .click()
  const row = page.getByRole('button', { name: /slide A new example/ })
  await expect(row).toHaveAttribute('aria-current', 'true')
  await page.getByRole('button', { name: 'Move slide up' }).click()
  await expect(
    page.getByRole('list', { name: 'Slides' }).getByRole('button').first(),
  ).toContainText('A new example')
})

test('drops and pastes images at the Beamer editor cursor without intercepting text', async ({
  page,
}) => {
  await openWorkspace(page)
  const editor = page.locator('.cm-content')
  await editor.fill('before after')
  await editor.press('Home')
  for (let index = 0; index < 'before'.length; index++) {
    await editor.press('ArrowRight')
  }
  await editor.evaluate((element) => {
    const dataTransfer = new DataTransfer()
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10])
    dataTransfer.items.add(
      new File([png], 'Dropped Plot.PNG', { type: 'image/png' }),
    )
    element.dispatchEvent(
      new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }),
    )
  })
  const figure = (path: string) =>
    `\\includegraphics[width=\\linewidth,height=0.5\\textheight,keepaspectratio]{${path}}`
  await expect(editor).toHaveText(
    `before${figure('assets/dropped-plot.png')} after`,
  )

  await editor.evaluate((element) => {
    const clipboardData = new DataTransfer()
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10])
    clipboardData.items.add(
      new File([png], 'pasted.png', { type: 'image/png' }),
    )
    element.dispatchEvent(
      new ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        clipboardData,
      }),
    )
  })
  await expect(editor).toHaveText(
    `before${figure('assets/dropped-plot.png')}${figure('assets/pasted.png')} after`,
  )
  await editor.evaluate((element) => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', ' pasted text')
    element.dispatchEvent(
      new ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        clipboardData,
      }),
    )
  })
  await expect(editor).toHaveText(
    `before${figure('assets/dropped-plot.png')}${figure('assets/pasted.png')} pasted text after`,
  )
})

test('Insert image opens the file picker and writes a root-relative Typst image reference', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByLabel('Title').fill('Asset import')
  await page.getByText('More options').click()
  await page.getByLabel('New project path').fill('./asset-import')
  await page.getByLabel('Slide engine').selectOption('typst')
  await page.getByRole('button', { name: 'Create project' }).click()
  const editor = page.locator('.cm-content')
  await expect(editor).toHaveAttribute('aria-label', /slide\.typ/)
  await editor.press('Control+End')
  await page.keyboard.press('ControlOrMeta+k')
  await page
    .getByRole('combobox', { name: 'Search commands' })
    .fill('Insert image')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('option', { name: /Insert image/ }).click()
  await (
    await chooser
  ).setFiles({
    name: 'Picked Figure.PDF',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-'),
  })

  await expect(editor).toContainText(
    '#image("/assets/picked-figure.pdf", width: 100%, height: 50%, fit: "contain")',
  )
  await page.getByRole('tab', { name: 'Files' }).click()
  await page.getByRole('button', { name: 'assets', exact: true }).click()
  await expect(
    page.getByRole('button', { name: 'picked-figure.pdf' }),
  ).toBeVisible()
})

test('drops a video into the navigator and creates an imported video slide', async ({
  page,
}) => {
  await openWorkspace(page)
  await page.getByRole('tab', { name: 'Insert', exact: true }).click()
  await page.getByRole('button', { name: 'Section', exact: true }).click()
  const sectionDialog = page.getByRole('dialog', { name: 'New section' })
  await sectionDialog.getByRole('textbox', { name: 'Title' }).fill('Clips')
  await sectionDialog.getByRole('button', { name: 'Create' }).click()
  await page.getByRole('tab', { name: 'Home', exact: true }).click()
  const bytes = await readFile('src/assets/mock/mock-slide.mp4')
  await page.locator('.source-section').evaluate((element, data) => {
    const transfer = new DataTransfer()
    transfer.items.add(
      new File([new Uint8Array(data)], 'Experiment.mp4', {
        type: 'video/mp4',
      }),
    )
    element.dispatchEvent(
      new DragEvent('drop', {
        bubbles: true,
        cancelable: true,
        dataTransfer: transfer,
      }),
    )
  }, Array.from(bytes))
  const imported = page.getByRole('button', { name: /slide Experiment/ })
  await expect(imported).toBeVisible()
  await expect(imported).toHaveAttribute('aria-current', 'true')
  await expect(imported.getByText('Video slide')).toBeVisible()
  await expect(imported.getByText('Ready')).toBeVisible()
  await expect(
    page
      .locator('.source-section')
      .filter({ hasText: 'Clips' })
      .getByRole('button', { name: /slide Experiment/ }),
  ).toBeVisible()
  await expect(page.getByTestId('preview-video-viewport')).toBeVisible()
  await expect(
    page.getByTestId('preview-video-viewport').locator('video'),
  ).toBeVisible()
  await expect(page.getByRole('button', { name: 'Build slide' })).toBeDisabled()
  await page.getByRole('button', { name: 'Present', exact: true }).click()
  await page.getByRole('checkbox', { name: 'Start in fullscreen' }).uncheck()
  await page
    .getByRole('checkbox', { name: /Autoplay videos with their saved audio/ })
    .check()
  await page.getByRole('button', { name: /start presentation/i }).click()
  await page.getByRole('button', { name: 'Next step' }).click()
  await page.getByRole('button', { name: 'Next step' }).click()
  const video = page.locator('.presenter-stage video')
  await expect(video).toBeVisible()
  await expect(video).toHaveJSProperty('controls', true)
  const automaticallyPlaying = await video.evaluate(
    (element) => !element.paused,
  )
  if (!automaticallyPlaying) {
    await expect(
      page.getByText(/Automatic playback was blocked by the browser/),
    ).toBeVisible()
    await page.getByRole('button', { name: 'Play', exact: true }).click()
    await expect
      .poll(() => video.evaluate((element) => element.paused))
      .toBe(false)
  }
  const handle = await video.elementHandle()
  await page.getByRole('button', { name: 'Previous step' }).click()
  await expect
    .poll(() => handle?.evaluate((element) => element.paused))
    .toBe(true)
  await page.getByRole('button', { name: 'Exit' }).click()
  await page.getByLabel('Autoplay').selectOption('off')
  await page.getByRole('button', { name: 'Present', exact: true }).click()
  await page.getByRole('checkbox', { name: 'Start in fullscreen' }).uncheck()
  await page.getByRole('button', { name: /start presentation/i }).click()
  await page.getByRole('button', { name: 'Next step' }).click()
  await page.getByRole('button', { name: 'Next step' }).click()
  await expect(page.locator('.presenter-stage video')).toHaveJSProperty(
    'paused',
    true,
  )
  await page.getByRole('button', { name: 'Exit' }).click()
  await page.getByLabel('Autoplay').selectOption('inherit')
  await page.getByRole('button', { name: 'Present', exact: true }).click()
  await page.getByRole('checkbox', { name: 'Start in fullscreen' }).uncheck()
  await page
    .getByRole('checkbox', { name: /Autoplay videos with their saved audio/ })
    .uncheck()
  await page.getByRole('button', { name: /start presentation/i }).click()
  await page.getByRole('button', { name: 'Next step' }).click()
  await page.getByRole('button', { name: 'Next step' }).click()
  await expect(page.locator('.presenter-stage video')).toHaveJSProperty(
    'paused',
    true,
  )
  await expect(
    page.getByRole('button', { name: 'Play', exact: true }),
  ).toBeVisible()
  // With autoplay off, "next" starts the waiting video.
  await page.keyboard.press('PageDown')
  await expect(page.locator('.presenter-stage video')).toHaveJSProperty(
    'paused',
    false,
  )
})

test('drops a video into the editor and offers a following video slide', async ({
  page,
}) => {
  await openWorkspace(page)
  const bytes = await readFile('src/assets/mock/mock-slide.mp4')
  await page.locator('.cm-content').evaluate((element, data) => {
    const transfer = new DataTransfer()
    transfer.items.add(
      new File([new Uint8Array(data)], 'Editor Clip.mp4', {
        type: 'video/mp4',
      }),
    )
    element.dispatchEvent(
      new DragEvent('drop', {
        bubbles: true,
        cancelable: true,
        dataTransfer: transfer,
      }),
    )
  }, Array.from(bytes))
  await expect(
    page.getByRole('button', { name: /slide Editor Clip/ }),
  ).toHaveAttribute('aria-current', 'true')
})

for (const engine of ['beamer', 'typst'] as const) {
  test(`creates a ${engine} layout and inserts an engine-specific snippet at the cursor`, async ({
    page,
  }) => {
    await page.goto('/')
    await page.getByLabel('Title').fill('Layouts')
    await page.getByText('More options').click()
    await page.getByLabel('New project path').fill('./layout-test')
    await page.getByLabel('Slide engine').selectOption(engine)
    await page.getByRole('button', { name: 'Create project' }).click()
    await page.getByRole('button', { name: 'New slide', exact: true }).click()
    const create = page.getByRole('dialog', { name: 'New text slide' })
    await create
      .getByRole('textbox', { name: 'Title' })
      .fill('Two perspectives')
    const picker = create.getByRole('group', { name: 'Layout' })
    await expect(
      picker.getByRole('radio', { name: 'Title and content' }),
    ).toBeChecked()
    await expect(picker.locator('.layout-card span')).toHaveText([
      'Blank',
      'Title',
      'Title and content',
      'Two columns',
      'Section divider',
      'Image and text',
      'Full image',
      'Equation',
      'Code',
      'Figure with caption',
      'Theorem',
    ])
    await picker.getByRole('radio', { name: 'Two columns' }).check()
    await create.getByRole('button', { name: 'Create' }).click()
    const editor = page.locator('.cm-content')
    await expect(editor).toContainText('Two perspectives')
    await expect(editor).toContainText(
      engine === 'beamer' ? '\\begin{columns}' : '#grid(',
    )

    await editor.press('ControlOrMeta+a')
    await page.keyboard.insertText('before after')
    await editor.press('Home')
    for (let i = 0; i < 'before'.length; i++) await editor.press('ArrowRight')
    await page.keyboard.press('ControlOrMeta+k')
    await page
      .getByRole('combobox', { name: 'Search commands' })
      .fill('snippet')
    await page.getByRole('option', { name: /Insert snippet/ }).click()
    const snippet = page.getByRole('dialog', { name: 'Insert snippet' })
    await snippet.getByRole('radio', { name: 'Code' }).check()
    await snippet.getByRole('button', { name: 'Insert', exact: true }).click()
    await expect(editor.locator('.cm-line')).toHaveText([
      'before',
      engine === 'beamer' ? /\\ttfamily print/ : /#raw\("print/,
      'after',
    ])
    await expect(editor).toBeFocused()
  })

  test(`organises ${engine} slides and Manim videos in persistent sections`, async ({
    page,
  }) => {
    await page.goto('/')
    await page.getByLabel('Title').fill(`${engine} sections`)
    await page.getByText('More options').click()
    await page.getByLabel('New project path').fill(`./${engine}-sections`)
    await page.getByLabel('Slide engine').selectOption(engine)
    await page.getByRole('button', { name: 'Create project' }).click()

    const createSection = async (title: string) => {
      await page.getByRole('tab', { name: 'Insert', exact: true }).click()
      await page.getByRole('button', { name: 'Section', exact: true }).click()
      const dialog = page.getByRole('dialog', { name: 'New section' })
      await dialog.getByRole('textbox', { name: 'Title' }).fill(title)
      await dialog.getByRole('button', { name: 'Create' }).click()
      await page.getByRole('tab', { name: 'Home', exact: true }).click()
    }
    await createSection('Foundations')
    await createSection('Examples')

    const titleRow = page.locator('.source-slide-row').filter({
      has: page.getByRole('button', { name: new RegExp(`${engine} sections`) }),
    })
    const foundations = page
      .locator('.source-section')
      .filter({ hasText: 'Foundations' })
    await titleRow.dragTo(foundations)
    await expect(
      foundations.getByRole('button', {
        name: new RegExp(`${engine} sections`),
      }),
    ).toBeVisible()
    await foundations
      .getByRole('button', { name: new RegExp(`${engine} sections`) })
      .click()

    await page.getByRole('tab', { name: 'Insert', exact: true }).click()
    await page.getByRole('button', { name: 'Video', exact: true }).click()
    const videoDialog = page.getByRole('dialog', { name: 'New video slide' })
    await videoDialog.getByRole('textbox', { name: 'Title' }).fill('Manim demo')
    await videoDialog.getByRole('button', { name: 'Create' }).click()
    await expect(
      foundations.getByRole('button', { name: /Manim demo/ }),
    ).toBeVisible()
    const examples = page
      .locator('.source-section')
      .filter({ hasText: 'Examples' })
    await dragBetween(
      page,
      foundations
        .locator('.source-slide-row')
        .filter({ hasText: 'Manim demo' }),
      examples,
    )
    await expect(
      examples.getByRole('button', { name: /Manim demo/ }),
    ).toBeVisible()
    await dragBetween(
      page,
      examples.locator('.source-slide-row').filter({ hasText: 'Manim demo' }),
      foundations,
    )
    await expect(
      foundations.getByRole('button', { name: /Manim demo/ }),
    ).toBeVisible()

    await foundations
      .getByRole('button', { name: 'Collapse section Foundations' })
      .click()
    await expect(
      foundations.getByRole('button', { name: /Manim demo/ }),
    ).not.toBeVisible()
    await foundations
      .getByRole('button', { name: 'Expand section Foundations' })
      .click()
    await foundations
      .getByRole('button', { name: 'Move section Foundations down' })
      .click()
    await expect(page.locator('.source-section').first()).toContainText(
      'Examples',
    )
    await foundations
      .getByRole('button', { name: 'Rename section Foundations' })
      .click()
    const rename = page.getByRole('dialog', { name: 'Rename section' })
    await rename.getByRole('textbox', { name: 'Title' }).fill('Core concepts')
    await rename.getByRole('button', { name: 'Save' }).click()
    const core = page
      .locator('.source-section')
      .filter({ hasText: 'Core concepts' })

    await examples
      .getByRole('button', { name: 'Delete section Examples' })
      .click()
    await expect(examples).toHaveCount(0)
    await expect(
      core.getByRole('button', { name: 'Delete section Core concepts' }),
    ).toBeDisabled()
  })
}

test('builds a mock video and renders final quality', async ({ page }) => {
  await openWorkspace(page)
  await page.getByRole('button', { name: /Faraday.s Law/ }).click()
  await page
    .getByRole('navigation', { name: 'Workspace controls' })
    .getByRole('button', { name: 'Build slide' })
    .click()
  await expect(page.getByText('Low quality', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Mark verified' }).click()
  await page.getByRole('button', { name: 'Render final quality' }).click()
  await expect(page.getByText('High quality', { exact: true })).toBeVisible()
  await expect
    .poll(() =>
      page
        .locator('video')
        .evaluate((video: HTMLVideoElement) => video.readyState),
    )
    .toBeGreaterThan(0)
  await page.screenshot({ path: test.info().outputPath('f3-video.png') })
})

test('presents built output and handles keyboard movement and blackout', async ({
  page,
}) => {
  await openWorkspace(page)
  await page.getByRole('button', { name: 'Present', exact: true }).click()
  await page.getByRole('checkbox', { name: 'Start in fullscreen' }).uncheck()
  await page.getByRole('button', { name: /start presentation/i }).click()
  await expect(page).toHaveURL(/\/present$/)
  await expect(page.locator('canvas').first()).toBeVisible()
  const [monitor] = await Promise.all([
    page.waitForEvent('popup'),
    page.getByRole('button', { name: 'Presenter view', exact: true }).click(),
  ])
  await expect(monitor.getByText('Slide 1 / 2', { exact: true })).toBeVisible()
  await page.bringToFront()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByText('Slide 2 / 2', { exact: true })).toBeVisible()
  await expect(monitor.getByText('Slide 2 / 2', { exact: true })).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('f4-presenter.png') })
  await monitor.screenshot({
    path: test.info().outputPath('f4-presenter-view.png'),
  })
  await page.keyboard.press('b')
  await expect(
    page.getByRole('button', { name: /restore output/i }),
  ).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page).toHaveURL(/\/workspace$/)
})

test('opens a file from the file tree with the keyboard', async ({ page }) => {
  await openWorkspace(page)
  await page.getByRole('tab', { name: 'Files' }).click()
  const tree = page.getByRole('tree', { name: 'Project files' })
  const folder = tree.getByRole('button', { name: 'template' })
  await folder.press('Enter')
  const file = tree.getByRole('button', { name: 'preamble.tex' })
  await expect(file).toBeVisible()
  await file.press('Space')
  await expect(
    page.getByRole('tab', { name: /preamble\.tex/ }),
  ).toHaveAttribute('aria-selected', 'true')
})

test('finds export in the command palette and downloads only after completion', async ({
  page,
}) => {
  await openWorkspace(page)
  await page.keyboard.press('Control+k')
  await page.getByRole('combobox', { name: 'Search commands' }).fill('export')
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: /export pdf/i }).click()
  await expect(dialog.getByRole('link', { name: /download/i })).toBeVisible()
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('link', { name: /download/i }).click(),
  ])
  expect(download.suggestedFilename()).toMatch(/\.pdf$/)
  await page.screenshot({ path: test.info().outputPath('f5-export.png') })
})
