import { createHash, randomUUID } from 'node:crypto'
import { unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page, type Response } from '@playwright/test'

const title = '001-title'
const faraday = '003-faradays-law'
const coil = '004-coil-demo'
const sourcePath = `slides/${faraday}/slide.tex`
const artifact = (slideId: string, file: string) =>
  `/artifacts/${slideId}/build/${file}`

type Job = {
  id: string
  slideId: string
  kind: string
  quality: 'low' | null
  status: string
  progress: number
}

const responseFor = (page: Page, method: string, path: string) =>
  page.waitForResponse((response) => {
    const url = new URL(response.url())
    return url.pathname === path && response.request().method() === method
  })

async function watchJobEvents(page: Page) {
  const session = await page.context().newCDPSession(page)
  const eventRequests = new Set<string>()
  const events: { name: string; job: Job }[] = []
  session.on('Network.requestWillBeSent', ({ requestId, request }) => {
    if (new URL(request.url).pathname === '/api/events') {
      eventRequests.add(requestId)
    }
  })
  session.on(
    'Network.eventSourceMessageReceived',
    ({ requestId, eventName, data }) => {
      if (
        eventRequests.has(requestId) &&
        (eventName === 'job.created' || eventName === 'job.updated')
      ) {
        events.push({
          name: eventName,
          job: (JSON.parse(data) as { job: Job }).job,
        })
      }
    },
  )
  await session.send('Network.enable')
  return events
}

async function expectB3Pdf(response: Response) {
  expect(response.status()).toBe(200)
  expect(response.headers()['content-type']).toContain('application/pdf')
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const load = getDocument({
    data: new Uint8Array(await response.body()),
    standardFontDataUrl: fileURLToPath(
      new URL(
        './standard_fonts/',
        import.meta.resolve('pdfjs-dist/package.json'),
      ),
    ).replaceAll('\\', '/'),
  })
  try {
    const pdf = await load.promise
    expect(pdf.numPages).toBe(3)
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number)
      const text = (await page.getTextContent()).items
        .flatMap((item) => ('str' in item ? [item.str] : []))
        .join(' ')
      expect(text).toContain('MOCK BUILD')
      expect(text).toContain(`placeholder page ${number} of 3`)
    }
  } finally {
    await load.destroy()
  }
}

test('edits, builds and presents the B3 demo over the live API', async ({
  page,
}) => {
  expect(
    process.env.SLIDEFORGE_LIVE_DISPOSABLE,
    'Start B3 with a disposable demo copy and opt in with SLIDEFORGE_LIVE_DISPOSABLE=1.',
  ).toBe('1')
  expect(
    process.env.VITE_DEMO_PROJECT_PATH,
    'Point the live UI at the same disposable project copy used by B3.',
  ).toBeTruthy()

  const events = await watchJobEvents(page)
  const controls = page.getByRole('navigation', { name: 'Workspace controls' })
  const slides = page.getByRole('list', { name: 'Slides' })
  const preview = page.locator('.studio-preview')
  const screenshots: { name: string; bytes: Buffer }[] = []
  const capture = async (target: Page, name: string) => {
    if (process.env.SLIDEFORGE_LIVE_SCREENSHOTS === '1') {
      screenshots.push({ name, bytes: await target.screenshot() })
    }
  }

  async function build(slideId: string, quality: Job['quality'] = null) {
    const [accepted] = await Promise.all([
      responseFor(page, 'POST', '/api/builds'),
      controls
        .getByRole('button', { name: 'Build slide', exact: true })
        .click(),
    ])
    expect(accepted.request().postDataJSON()).toMatchObject({
      scope: 'slide',
      slideId,
    })
    expect(accepted.status()).toBe(202)
    const job = (await accepted.json()) as Job
    expect(job).toMatchObject({ kind: 'build-slide', slideId, quality })
    expect(['queued', 'running']).toContain(job.status)
    await expect
      .poll(() =>
        events
          .filter((event) => event.job.id === job.id)
          .map((event) => `${event.name}:${event.job.status}`),
      )
      .toEqual(
        expect.arrayContaining([
          'job.created:queued',
          'job.updated:running',
          'job.updated:succeeded',
        ]),
      )
    const region = page.getByRole('region', { name: 'Build console' })
    // A successful build hides the console; open it again to read the job.
    await expect(region).toBeHidden()
    await page.getByRole('button', { name: 'Console', exact: true }).click()
    await region.getByRole('tab', { name: 'Jobs', exact: true }).click()
    const row = region.getByRole('listitem').filter({
      has: page.getByLabel(`Progress for ${job.id}`, { exact: true }),
    })
    await expect(row.getByText('succeeded', { exact: true })).toBeVisible()
  }

  await test.step('open the eight-slide demo through Welcome and connect SSE', async () => {
    await page.goto('/')
    await expect(page.getByText('Mock mode')).toHaveCount(0)
    const [opened, stream] = await Promise.all([
      responseFor(page, 'POST', '/api/project/open'),
      responseFor(page, 'GET', '/api/events'),
      page.getByRole('button', { name: 'Open demo project' }).click(),
    ])
    expect(opened.status()).toBe(200)
    expect(await opened.json()).toMatchObject({
      manifest: {
        title: 'Electromagnetic Induction',
        slides: [
          title,
          '002-magnetic-flux',
          faraday,
          coil,
          '005-lenzs-law',
          '006-summary',
          '007-interactive-wave',
          '008-interactive-wave-3d',
        ],
      },
    })
    expect(stream.status()).toBe(200)
    expect(stream.headers()['content-type']).toContain('text/event-stream')
    await expect(page).toHaveURL(/\/workspace$/)
    await expect(page.getByText(/^Mock builds$/i)).toBeVisible()
  })

  await test.step('edit Faraday’s source and re-read the saved bytes from B3', async () => {
    await slides.getByRole('button', { name: /Faraday.s Law/ }).click()
    const editor = page.locator('.cm-content')
    await expect(editor).toHaveAttribute(
      'aria-label',
      `Source editor: ${sourcePath}`,
    )
    await page.getByRole('checkbox', { name: 'Autosave' }).uncheck()

    const fileUrl = `/api/files?path=${encodeURIComponent(sourcePath)}`
    const original = await page.request.get(fileUrl)
    expect(original.status()).toBe(200)
    const { content } = (await original.json()) as { content: string }
    const eol = content.includes('\r\n') ? '\r\n' : '\n'
    const comment = `% F6 live acceptance ${randomUUID()}\n`
    const savedComment = comment.replace('\n', eol)
    await editor.press('Control+Home')
    await page.keyboard.insertText(comment)

    const externalContent = `% F6 external editor ${randomUUID()}${eol}${content}`
    const projectPath = process.env.VITE_DEMO_PROJECT_PATH
    if (!projectPath)
      throw new Error('A disposable demo project path is required.')
    await writeFile(join(projectPath, sourcePath), externalContent)
    const conflict = page
      .getByRole('alert')
      .filter({ hasText: 'changed outside Kernova Slides' })
    await expect(conflict).toBeVisible({ timeout: 10_000 })

    const save = page.getByRole('button', { name: 'Save', exact: true })
    await expect(save).toBeDisabled()
    await conflict.getByRole('button', { name: 'Keep my version' }).click()
    const [saved] = await Promise.all([
      responseFor(page, 'PUT', '/api/files'),
      save.click(),
    ])
    expect(saved.status()).toBe(200)
    expect(saved.request().postDataJSON()).toEqual({
      path: sourcePath,
      content: savedComment + content,
      expectedHash: createHash('sha256')
        .update(externalContent, 'utf8')
        .digest('hex'),
    })
    expect(await saved.json()).toMatchObject({
      path: sourcePath,
      written: true,
      expectedHash: expect.any(String),
    })
    await expect(save).toBeDisabled()
    const persisted = await page.request.get(fileUrl)
    expect(persisted.status()).toBe(200)
    expect(await persisted.json()).toMatchObject({
      path: sourcePath,
      content: savedComment + content,
    })

    const cleanExternalContent = `% F6 clean external update ${randomUUID()}${eol}${content}`
    await writeFile(join(projectPath, sourcePath), cleanExternalContent)
    await expect(editor).toContainText(cleanExternalContent.split(eol)[0])
    await expect(save).toBeDisabled()

    await unlink(join(projectPath, sourcePath))
    const deletedConflict = page
      .getByRole('alert')
      .filter({ hasText: 'was deleted outside Kernova Slides' })
    await expect(deletedConflict).toBeVisible({ timeout: 10_000 })
    await deletedConflict
      .getByRole('button', { name: 'Restore my version' })
      .click()
    const [restored] = await Promise.all([
      responseFor(page, 'PUT', '/api/files'),
      save.click(),
    ])
    expect(restored.status()).toBe(200)
    expect(restored.request().postDataJSON()).toMatchObject({
      path: sourcePath,
      expectedHash: null,
    })
    await expect(save).toBeDisabled()
    expect(await (await page.request.get(fileUrl)).json()).toMatchObject({
      content: cleanExternalContent,
    })

    const refreshedContent = `% F6 refreshed externally ${randomUUID()}${eol}${content}`
    await editor.click()
    await editor.press('Control+Home')
    await page.keyboard.insertText(`% local draft ${randomUUID()}\n`)
    await writeFile(join(projectPath, sourcePath), refreshedContent)
    await expect(conflict).toBeVisible({ timeout: 10_000 })
    await conflict.getByRole('button', { name: 'Reload from disk' }).click()
    await expect(editor).toContainText(refreshedContent.split(eol)[0])
    await expect(save).toBeDisabled()
  })

  await test.step('build a labelled PDF and navigate the three real overlay pages', async () => {
    const [pdf] = await Promise.all([
      responseFor(page, 'GET', artifact(faraday, 'slide.pdf')),
      build(faraday),
    ])
    await expectB3Pdf(pdf)
    await expect(page.getByText('Mock builds', { exact: true })).toBeVisible()
    const next = preview.getByRole('button', { name: 'Next page' })
    const previous = preview.getByRole('button', { name: 'Previous page' })
    await expect(previous).toBeDisabled()
    for (const number of [1, 2, 3]) {
      await expect(
        preview.getByRole('img', {
          name: `Faraday's Law, page ${number} of 3`,
        }),
      ).toBeVisible()
      if (number < 3) await next.click()
    }
    await expect(next).toBeDisabled()
    await controls.getByRole('tab', { name: 'Help', exact: true }).click()
    const launcher = controls.getByRole('button', { name: 'Search commands' })
    await launcher.click()
    const search = page.getByRole('combobox', { name: 'Search commands' })
    await search.fill('previous pdf overlay')
    await search.press('Enter')
    await expect(preview.getByText('Page 2 / 3', { exact: true })).toBeVisible()
    await expect(launcher).toBeFocused()
    await controls.getByRole('tab', { name: 'Home', exact: true }).click()
    await capture(page, 'f6-live-overlays.png')
  })

  await test.step('present fullscreen with notes, a running timer and a synced second window', async () => {
    await slides
      .getByRole('button', { name: /Electromagnetic Induction/ })
      .click()
    await build(title)
    await controls.getByRole('button', { name: 'Present', exact: true }).click()
    const preflight = page.getByRole('dialog', {
      name: 'Presentation preflight',
    })
    await preflight.getByLabel('Slide depth').selectOption('core')
    await expect(preflight.getByText('6 of 6 slides available')).toBeVisible()
    await expect(preflight.getByLabel('Start in fullscreen')).toBeChecked()
    await preflight.getByRole('button', { name: 'Start presentation' }).click()
    await expect(page).toHaveURL(/\/present$/)
    await expect
      .poll(() => page.evaluate(() => !!document.fullscreenElement))
      .toBe(true)
    await expect(
      page.getByRole('img', { name: 'Electromagnetic Induction, page 1 of 1' }),
    ).toBeVisible()

    await page.getByRole('button', { name: /^Notes/ }).click()
    await page.getByRole('button', { name: /^Timer/ }).click()
    const audienceNotes = page.getByRole('complementary', {
      name: 'Speaker notes',
    })
    await expect(audienceNotes).toContainText(
      'changing magnetic flux produces an electromotive force',
    )
    const timer = page.getByRole('timer', { name: 'Elapsed time' })
    await expect(timer).toHaveText(/\d{2}:\d{2}:\d{2}/)
    await expect(timer).not.toHaveText(await timer.innerText())

    const [monitor] = await Promise.all([
      page.waitForEvent('popup'),
      page.getByRole('button', { name: 'Presenter view', exact: true }).click(),
    ])
    await expect(monitor).toHaveURL(/\/presenter-view\?session=/)
    await expect(
      monitor.getByText('Slide 1 / 6', { exact: true }),
    ).toBeVisible()
    await expect(
      monitor.getByRole('timer', { name: 'Elapsed time' }),
    ).toBeVisible()
    await page.bringToFront()
    await page.keyboard.press('ArrowRight')
    await expect(page.getByText('Slide 2 / 6', { exact: true })).toBeVisible()
    await expect(
      monitor.getByText('Slide 2 / 6', { exact: true }),
    ).toBeVisible()
    const notes =
      'Flux measures how much of the magnetic field passes through a surface.'
    await expect(audienceNotes).toContainText(notes)
    await expect(
      monitor.getByRole('complementary', { name: 'Speaker notes' }),
    ).toContainText(notes)
    await expect(
      page.getByRole('img', { name: 'Magnetic Flux, page 1 of 1' }),
    ).toBeVisible()
    await page.keyboard.press('ArrowRight')
    const firstOverlay = "Faraday's Law, page 1 of 3"
    await expect(page.getByRole('img', { name: firstOverlay })).toBeVisible()
    await expect(
      monitor
        .getByRole('region', { name: 'Current slide' })
        .getByRole('img', { name: firstOverlay }),
    ).toBeVisible()
    await page.keyboard.press('ArrowRight')
    const overlay = "Faraday's Law, page 2 of 3"
    await expect(page.getByRole('img', { name: overlay })).toBeVisible()
    await expect(
      monitor
        .getByRole('region', { name: 'Current slide' })
        .getByRole('img', { name: overlay }),
    ).toBeVisible()
    await capture(monitor, 'f6-live-presenter-view.png')
    await monitor.close()
    await page.getByRole('button', { name: /^Exit/ }).click()
    await expect(page).toHaveURL(/\/workspace$/)
  })

  await test.step('build and play the B3 low-quality MP4 and load its poster', async () => {
    const [mp4] = await Promise.all([
      responseFor(page, 'GET', artifact(coil, 'scene.low.mp4')),
      slides.getByRole('button', { name: /Coil Demonstration/ }).click(),
    ])
    await build(coil, 'low')
    // The slide list may have the poster cached already.
    const poster = await page.request.get(artifact(coil, 'poster.png'))
    expect([200, 206]).toContain(mp4.status())
    expect(mp4.headers()['content-type']).toContain('video/mp4')
    if (mp4.status() === 206) {
      expect(mp4.headers()['content-range']).toMatch(/^bytes \d+-\d+\/\d+$/)
    }
    expect(poster.status()).toBe(200)
    expect(poster.headers()['content-type']).toContain('image/png')
    await expect(page.getByText('Mock builds', { exact: true })).toBeVisible()
    await expect(
      preview.getByText('Low quality', { exact: true }),
    ).toBeVisible()
    const video = preview.locator('video')
    await expect(video).toBeVisible()
    await expect
      .poll(() =>
        video.evaluate((element: HTMLVideoElement) => [
          element.videoWidth,
          element.videoHeight,
        ]),
      )
      .toEqual([640, 360])
    await video.evaluate((element: HTMLVideoElement) => element.play())
    await expect
      .poll(() =>
        video.evaluate((element: HTMLVideoElement) => element.currentTime),
      )
      .toBeGreaterThan(0.1)
    await capture(page, 'f6-live-video.png')
  })

  await Promise.all(
    screenshots.map(({ name, bytes }) =>
      writeFile(test.info().outputPath(name), bytes),
    ),
  )
})
