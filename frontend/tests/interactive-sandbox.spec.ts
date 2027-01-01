import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'

async function createInteractiveSlide(
  page: Page,
  title: string,
  source: string,
  setup: {
    renderer?: 'canvas' | 'webgl'
    parameters?: Record<string, unknown>
  } = {},
) {
  await page.goto('/workspace')
  await expect(page.getByText('Mock mode', { exact: true })).toBeVisible()
  await page.getByRole('tab', { name: 'Insert' }).click()
  await page.getByRole('button', { name: 'Interactive', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'New interactive slide' })
  await dialog.getByLabel('Title').fill(title)
  await dialog.getByRole('button', { name: 'Create' }).click()

  const id = `004-${title.toLowerCase().replaceAll(' ', '-')}`
  const directory = page.locator(`[data-path="slides/${id}"]`)
  await page.getByRole('tab', { name: 'Files' }).click()
  await directory.click()
  if (setup.renderer || setup.parameters) {
    await page.locator(`[data-path="slides/${id}/slide.json"]`).click()
    const metadataEditor = page.getByRole('textbox', {
      name: `Source editor: slides/${id}/slide.json`,
    })
    await metadataEditor.fill(
      JSON.stringify({
        id,
        title,
        type: 'interactive',
        notes: '',
        depth: 'core',
        durationSec: null,
        video: null,
        script: 'slide.js',
        fallback: 'fallback.png',
        ...(setup.renderer ? { renderer: setup.renderer } : {}),
        parameters: setup.parameters ?? {},
      }),
    )
    const metadataSave = page.getByRole('button', { name: 'Save', exact: true })
    await metadataSave.click()
    await expect(metadataSave).toBeDisabled()
  }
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

test('show keys still work after clicking an interactive slide', async ({
  page,
}) => {
  const title = 'Focus Check'
  await createInteractiveSlide(
    page,
    title,
    'ctx.fillRect(0, 0, canvas.width, canvas.height);',
  )
  const frame = page.locator(`iframe[title="${title} interactive canvas"]`)
  await expect(frame).toHaveAttribute('data-ready', 'true')
  await page
    .frameLocator(`iframe[title="${title} interactive canvas"]`)
    .locator('canvas')
    .click()
  await page.keyboard.press('ArrowLeft')
  await expect(page.getByText(/Slide 1 \/ \d+/)).toBeVisible()
})

for (const [name, callback] of [
  ['Static Drawing', ''],
  ['Parameter Redraw', 'self.onParametersChanged = draw;'],
]) {
  test(`${name.toLowerCase()} stays visible when the canvas is resized`, async ({
    page,
  }) => {
    await createInteractiveSlide(
      page,
      name,
      `const draw = () => {
  ctx.fillStyle = '#ff0000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
};
draw();
${callback}`,
    )
    const frameTitle = `${name} interactive canvas`
    await expect(page.locator(`iframe[title="${frameTitle}"]`)).toHaveAttribute(
      'data-ready',
      'true',
    )
    const canvas = page
      .frameLocator(`iframe[title="${frameTitle}"]`)
      .locator('canvas')
    const red = () =>
      canvas.evaluate((element: HTMLCanvasElement) => {
        const copy = document.createElement('canvas')
        copy.width = copy.height = 1
        const context = copy.getContext('2d')!
        context.drawImage(element, 0, 0, 1, 1)
        return context.getImageData(0, 0, 1, 1).data[0]
      })

    await page.waitForTimeout(500)
    await expect.poll(red).toBe(255)
    // The show is fullscreen, so shrink the frame rather than the window.
    await page
      .locator(`iframe[title="${frameTitle}"]`)
      .evaluate((frame: HTMLIFrameElement) => {
        frame.style.width = '60%'
      })
    await page.waitForTimeout(500)
    await expect.poll(red).toBe(255)
  })
}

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

test('WebGL interactive slides render locally and support camera controls', async ({
  page,
}) => {
  test.setTimeout(60_000)
  const title = 'WebGL Wave'
  const parameters = {
    amplitude: { type: 'number', default: 0.8, min: 0, max: 1.5 },
    frequency: { type: 'number', default: 2, min: 0.5, max: 4 },
    phase: { type: 'number', default: 0, min: -3.14159, max: 3.14159 },
  }
  const source = await readFile(
    new URL(
      '../../fixtures/demo-lecture/slides/008-interactive-wave-3d/slide.js',
      import.meta.url,
    ),
    'utf8',
  )
  await createInteractiveSlide(page, title, source, {
    renderer: 'webgl',
    parameters,
  })

  const frameTitle = `${title} interactive canvas`
  const audienceFrame = page.locator(`iframe[title="${frameTitle}"]`)
  const errorAlert = page.getByRole('alert')
  await expect
    .poll(
      async () => {
        if ((await audienceFrame.getAttribute('data-ready')) === 'true')
          return 'ready'
        const errors = await errorAlert.allTextContents()
        return errors.length ? `error: ${errors.join(' ')}` : 'starting'
      },
      { timeout: 30_000 },
    )
    .toBe('ready')
  await expect(page.getByRole('button', { name: 'Reset view' })).toBeVisible()

  const audienceCanvas = page
    .frameLocator(`iframe[title="${frameTitle}"]`)
    .locator('canvas')
  const before = (await audienceCanvas.screenshot()).toString('base64')
  const bounds = await audienceCanvas.boundingBox()
  if (!bounds) throw new Error('Audience WebGL canvas has no visible bounds.')
  await page.mouse.move(
    bounds.x + bounds.width / 2,
    bounds.y + bounds.height / 2,
  )
  await page.mouse.down()
  await page.mouse.move(
    bounds.x + bounds.width * 0.75,
    bounds.y + bounds.height / 2,
    { steps: 4 },
  )
  await page.mouse.up()
  await expect
    .poll(() =>
      audienceCanvas.screenshot().then((image) => image.toString('base64')),
    )
    .not.toBe(before)

  await page.getByRole('button', { name: 'Reset view' }).click()
  await expect(page.getByRole('button', { name: 'Reset view' })).toBeVisible()
  await page.keyboard.press('Escape')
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

test('parameter controls synchronize the presenter and audience canvases', async ({
  page,
}) => {
  const title = 'Parameter Sync'
  const id = '004-parameter-sync'
  await page.goto('/workspace')
  await expect(page.getByText('Mock mode', { exact: true })).toBeVisible()
  await page.getByRole('tab', { name: 'Insert' }).click()
  await page.getByRole('button', { name: 'Interactive', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'New interactive slide' })
  await dialog.getByLabel('Title').fill(title)
  await dialog.getByRole('button', { name: 'Create' }).click()

  await page.getByRole('tab', { name: 'Files' }).click()
  await page.locator(`[data-path="slides/${id}"]`).click()
  await page.locator(`[data-path="slides/${id}/slide.json"]`).click()
  const metadataEditor = page.getByRole('textbox', {
    name: `Source editor: slides/${id}/slide.json`,
  })
  await metadataEditor.fill(
    JSON.stringify({
      id,
      title,
      type: 'interactive',
      notes: '',
      depth: 'core',
      durationSec: null,
      video: null,
      script: 'slide.js',
      fallback: 'fallback.png',
      parameters: {
        amplitude: { type: 'number', default: 1, min: 0, max: 4 },
      },
    }),
  )
  let save = page.getByRole('button', { name: 'Save', exact: true })
  await save.click()
  await expect(save).toBeDisabled()

  await page.locator(`[data-path="slides/${id}/slide.js"]`).click()
  const sourceEditor = page.getByRole('textbox', {
    name: `Source editor: slides/${id}/slide.js`,
  })
  await sourceEditor.fill(`
const draw = () => {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.font = '32px sans-serif';
  ctx.fillText(String(parameters.amplitude), 20, 40);
};
draw();
self.onParametersChanged = draw;
`)
  save = page.getByRole('button', { name: 'Save', exact: true })
  await save.click()
  await expect(save).toBeDisabled()

  await page.getByRole('button', { name: 'Present', exact: true }).click()
  await page
    .getByRole('dialog', { name: 'Presentation preflight' })
    .getByRole('button', { name: 'Start presentation' })
    .click()
  await page.getByRole('button', { name: 'Next step' }).click()
  const frameTitle = `${title} interactive canvas`
  const audienceFrame = page.locator(`iframe[title="${frameTitle}"]`)
  await expect(audienceFrame).toHaveAttribute('data-ready', 'true')

  const [monitor] = await Promise.all([
    page.waitForEvent('popup'),
    page.getByRole('button', { name: 'Presenter view', exact: true }).click(),
  ])
  const control = monitor.getByRole('slider', { name: 'amplitude' })
  await expect(control).toBeVisible()
  const audienceCanvas = page
    .frameLocator(`iframe[title="${frameTitle}"]`)
    .locator('canvas')
  const audienceBefore = await audienceCanvas.evaluate((canvas) =>
    canvas.toDataURL(),
  )

  await control.focus()
  await control.press('End')
  await expect(monitor.getByText('4', { exact: true })).toBeVisible()
  await expect
    .poll(() => audienceCanvas.evaluate((canvas) => canvas.toDataURL()))
    .not.toBe(audienceBefore)
  await page.keyboard.press('Escape')
  await monitor.close()
})
