import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'

test('saves every dirty source buffer and reopens the native presentation', async ({
  page,
}) => {
  expect(process.env.SLIDEFORGE_LIVE_DISPOSABLE).toBe('1')
  expect(process.env.VITE_DEMO_PROJECT_PATH).toBeTruthy()
  const root = await mkdtemp(join(tmpdir(), 'paper-pos-browser-'))
  try {
    const packagePath = join(root, 'Induction live.pos')
    const jobs = async () =>
      (await (await page.request.get('/api/jobs')).json()).jobs
    const previousJobs = await jobs()
    await page.goto('/')
    await page.getByRole('button', { name: 'Open demo project' }).click()
    const controls = page.getByRole('navigation', {
      name: 'Workspace controls',
    })
    page.once('dialog', (dialog) => dialog.accept(packagePath))
    await controls
      .getByRole('button', { name: 'Save .pos', exact: true })
      .click()
    await expect(page.getByText('.pos · Saved', { exact: true })).toBeVisible()
    const initial = await (
      await page.request.get('/api/project/package')
    ).json()
    expect(initial).toMatchObject({ path: packagePath, dirty: false })

    await page.getByRole('checkbox', { name: 'Autosave' }).uncheck()
    const editor = page.locator('.cm-content')
    const slides = page.getByRole('list', { name: 'Slides' })
    const drafts = [
      {
        id: '002-magnetic-flux',
        name: /Magnetic Flux/,
        text: '% packaged first draft\n',
      },
      {
        id: '003-faradays-law',
        name: /Faraday.s Law/,
        text: '% packaged second draft\n',
      },
    ]
    for (const draft of drafts) {
      await slides.getByRole('button', { name: draft.name }).click()
      await expect(editor).toHaveAttribute(
        'aria-label',
        `Source editor: slides/${draft.id}/slide.tex`,
      )
      await editor.press('Control+Home')
      await page.keyboard.insertText(draft.text)
    }
    await expect(
      page.getByText('.pos · Unsaved changes', { exact: true }),
    ).toBeVisible()
    await controls.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByText('.pos · Saved', { exact: true })).toBeVisible()

    await page.getByRole('link', { name: 'Kernova Slides home' }).click()
    await page.getByRole('button', { name: /Induction live\.pos/ }).click()
    await expect(page.getByText('.pos · Saved', { exact: true })).toBeVisible()
    const reopened = await (
      await page.request.get('/api/project/package')
    ).json()
    expect(reopened).toEqual(initial)
    for (const draft of drafts) {
      const file = await page.request.get(
        `/api/files?path=${encodeURIComponent(`slides/${draft.id}/slide.tex`)}`,
      )
      expect(file.ok()).toBe(true)
      expect((await file.json()).content.replaceAll('\r\n', '\n')).toContain(
        draft.text,
      )
    }
    expect(await jobs()).toEqual(previousJobs)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
