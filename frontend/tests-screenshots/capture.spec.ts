import { execFileSync } from 'node:child_process'
import { copyFile, mkdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test, type Locator, type Page } from '@playwright/test'

const repoRoot = fileURLToPath(new URL('../../', import.meta.url))
const output = path.join(repoRoot, 'build-logs')

test('capture the current app over the live API', async ({
  page,
}, testInfo) => {
  const screenshots: { file: string; description: string }[] = []
  const browserErrors: string[] = []
  const pageErrors: string[] = []
  function observePage(target: Page) {
    target.on('console', (message) => {
      if (message.type() === 'error') browserErrors.push(message.text())
    })
    target.on('pageerror', (error) => pageErrors.push(error.message))
  }
  observePage(page)
  page.context().on('page', observePage)
  const staging = testInfo.outputPath('screenshots')
  await mkdir(staging, { recursive: true })

  async function capture(
    file: string,
    description: string,
    target: Page | Locator = page,
  ) {
    const capturePage = 'page' in target ? target.page() : target
    await capturePage.mouse.move(0, 0)
    await capturePage.evaluate(() => {
      if (document.activeElement instanceof HTMLElement)
        document.activeElement.blur()
    })
    await expect(capturePage.getByRole('tooltip')).toHaveCount(0)
    await capturePage.evaluate(() => document.fonts.ready)
    await target.screenshot({
      path: path.join(staging, file),
      animations: 'disabled',
      caret: 'hide',
      ...('page' in target ? {} : { fullPage: true }),
    })
    screenshots.push({ file, description })
  }

  async function closeDialog() {
    await page.getByRole('dialog').press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
  }

  await page.goto('/')
  await expect(page.getByText('Live API', { exact: true })).toBeVisible()
  await expect(
    page.getByRole('heading', { name: /Open your lecture/ }),
  ).toBeVisible()
  await capture('01-homepage-light.png', 'Homepage, light theme')
  await page.getByRole('button', { name: 'New project', exact: true }).click()
  const createProject = page.getByRole('region', { name: 'Create a project' })
  await createProject.getByLabel('Slide engine').selectOption('typst')
  await capture(
    '02-new-project-page.png',
    'New project form with the Typst engine selected',
    createProject,
  )
  await page.getByRole('button', { name: 'Switch to dark theme' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'graphite')
  await capture('03-homepage-dark.png', 'Homepage, dark theme')
  await page.getByRole('button', { name: 'Switch to light theme' }).click()

  await page.getByRole('button', { name: 'Open Maxwell demo' }).click()
  await expect(page).toHaveURL(/\/workspace$/)
  await expect(
    page.getByText('Live API · mock builder', { exact: true }),
  ).toBeVisible()
  await expect(page.locator('.studio-preview canvas')).toBeVisible()
  await expect(page.getByRole('region', { name: 'Build console' })).toHaveCount(
    0,
  )
  await capture(
    '04-editor-workspace-light.png',
    'Default light workspace: slide thumbnails, preview and slide properties',
  )
  const controls = page.getByRole('navigation', { name: 'Workspace controls' })
  const view = page.getByRole('radiogroup', { name: 'View preset' })
  await capture(
    '05-command-buttons-toolbar.png',
    'Command bar: save, layouts, slide actions, export and presentation',
    page.locator('.studio-bar'),
  )

  await controls
    .getByRole('button', { name: 'AI assistant', exact: true })
    .click()
  const ai = page.getByRole('complementary', { name: 'AI assistant' })
  await ai.getByRole('checkbox', { name: /I agree/ }).check()
  await ai
    .getByLabel('Request', { exact: true })
    .fill('Make this slide more concise while keeping its equations.')
  await ai.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(ai.getByRole('region', { name: 'Proposed edit' })).toBeVisible()
  await expect(
    ai.getByRole('button', { name: 'Accept', exact: true }),
  ).toBeEnabled()
  await capture(
    '06-ai-assistant-panel.png',
    'Offline fake AI provider: consent, request and proposed diff; not applied',
  )
  await ai.getByRole('button', { name: 'Reject', exact: true }).click()
  await expect(ai.getByText('Rejected. Nothing was changed.')).toBeVisible()
  await controls
    .getByRole('button', { name: 'AI assistant', exact: true })
    .click()

  await controls.getByRole('tab', { name: 'Build', exact: true }).click()
  const [accepted] = await Promise.all([
    page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/api/builds' &&
        response.request().method() === 'POST',
    ),
    controls.getByRole('button', { name: 'Build all', exact: true }).click(),
  ])
  expect(accepted.status()).toBe(202)
  const { id: jobId } = (await accepted.json()) as { id: string }
  const jobURL = `/api/jobs/${encodeURIComponent(jobId)}`
  await expect
    .poll(async () => {
      const response = await page.request.get(jobURL)
      expect(response.ok()).toBeTruthy()
      const job = (await response.json()) as { status: string }
      if (job.status === 'failed' || job.status === 'cancelled')
        throw new Error(`Build all ${jobId} ${job.status}`)
      return job.status
    })
    .toBe('succeeded')
  const jobResponse = await page.request.get(jobURL)
  expect(jobResponse.ok()).toBeTruthy()
  const job: unknown = await jobResponse.json()
  const consolePanel = page.getByRole('region', { name: 'Build console' })
  await expect(page.getByText('Build done', { exact: true })).toBeVisible()
  await controls.getByRole('button', { name: 'Show jobs' }).click()
  await controls.getByRole('tab', { name: 'Home', exact: true }).click()
  await consolePanel.getByRole('tab', { name: 'Jobs', exact: true }).click()
  await expect(
    consolePanel.getByText('succeeded', { exact: true }),
  ).toBeVisible()
  await expect(page.locator('.studio-preview canvas')).toBeVisible()
  await capture(
    '07-build-jobs-mock-output.png',
    'Successful Build all; mock output',
  )
  await consolePanel
    .getByRole('tab', { name: 'Build log', exact: true })
    .click()
  await expect(consolePanel.locator('.console-line').last()).toContainText(
    'Assembled 10-page deck from 10 slide(s).',
  )
  const buildLines = await consolePanel
    .locator('.console-line')
    .allTextContents()
  expect(buildLines).toHaveLength(11)
  await capture(
    '08-build-log-console.png',
    'Build log from the actual mock build',
  )
  await consolePanel.getByRole('tab', { name: /^Problems/ }).click()
  await expect(
    consolePanel.locator('.console-problem-row').first(),
  ).toBeVisible()
  await capture('09-problems-tab.png', 'Problems and mock-builder diagnostics')
  await consolePanel
    .getByRole('tab', { name: 'Build log', exact: true })
    .click()

  await controls
    .getByRole('button', { name: 'Command palette', exact: true })
    .click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await capture('10-command-palette.png', 'Command palette')
  await closeDialog()
  await controls.getByRole('button', { name: 'Settings', exact: true }).click()
  await expect(
    page.getByRole('dialog', { name: 'Settings', exact: true }),
  ).toBeVisible()
  await capture('11-settings.png', 'Settings dialog')
  await closeDialog()
  await controls.getByRole('button', { name: 'Export', exact: true }).click()
  await expect(
    page.getByRole('dialog', { name: 'Export PDF', exact: true }),
  ).toBeVisible()
  await capture('12-export-dialog.png', 'PDF handout export options')
  await closeDialog()
  await page.getByRole('tab', { name: 'Files', exact: true }).click()
  await expect(page.getByRole('tree')).toBeVisible()
  await capture('13-files-explorer.png', 'Project files explorer')
  await page.getByRole('tab', { name: 'Slides', exact: true }).click()
  await controls.getByRole('tab', { name: 'View', exact: true }).click()
  await controls.getByRole('button', { name: 'Console', exact: true }).click()
  await controls.getByRole('tab', { name: 'Home', exact: true }).click()
  await expect(consolePanel).toHaveCount(0)
  await controls.getByRole('button', { name: 'Theme', exact: true }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'graphite')
  await capture('14-editor-workspace-dark.png', 'Editor workspace, dark theme')

  await controls.getByRole('button', { name: 'Present', exact: true }).click()
  const preflight = page.getByRole('dialog', { name: 'Presentation preflight' })
  await expect(preflight.getByText('10 of 10 slides available')).toBeVisible()
  await capture(
    '15-present-preflight.png',
    'Presentation readiness and options',
  )
  await preflight.getByLabel('Start in fullscreen').uncheck()
  await preflight.getByRole('button', { name: 'Start presentation' }).click()
  await expect(page).toHaveURL(/\/present$/)
  await expect(page.locator('.presenter-stage canvas')).toBeVisible()
  await capture(
    '16-presentation.png',
    'Running presentation with mock-built slide',
  )
  const popup = page.waitForEvent('popup')
  await page
    .getByRole('button', { name: 'Presenter view', exact: true })
    .click()
  const monitor = await popup
  await monitor.setViewportSize({ width: 1600, height: 900 })
  await expect(monitor.locator('canvas').first()).toBeVisible()
  await expect(monitor.locator('canvas').nth(1)).toBeVisible()
  await capture(
    '17-presenter-view.png',
    'Presenter monitor with current and next slides',
    monitor,
  )
  await monitor.close()
  await page.keyboard.press('Escape')
  await expect(page).toHaveURL(/\/workspace$/)
  await controls.getByRole('button', { name: 'Theme', exact: true }).click()
  await page.getByRole('button', { name: 'New slide', exact: true }).click()
  await expect(
    page.getByRole('dialog', { name: 'New text slide' }),
  ).toBeVisible()
  await capture(
    '18-new-slide-layouts.png',
    'New text slide dialog with the layout gallery',
  )
  await closeDialog()
  await view.getByRole('radio', { name: 'Source', exact: true }).check()
  await expect(page.locator('.cm-content')).toContainText('\\begin{frame}')
  await capture('19-code-only.png', 'Code-only editor layout')
  await view.getByRole('radio', { name: 'Split', exact: true }).check()
  await expect(page.locator('.studio-preview canvas')).toBeVisible()
  await capture(
    '23-source-editing.png',
    'Source editing beside the preview, opened with Edit source',
  )
  await view.getByRole('radio', { name: 'Slide', exact: true }).check()
  await controls.getByRole('tab', { name: 'View', exact: true }).click()
  const slidePanel = controls.getByRole('button', { name: 'Slide panel' })
  const properties = controls.getByRole('button', { name: 'Slide properties' })
  await slidePanel.click()
  await properties.click()
  await expect(page.locator('.studio-preview canvas')).toBeVisible()
  await capture(
    '20-preview-only.png',
    'Preview only: slide and properties panels hidden',
  )
  await slidePanel.click()
  await properties.click()
  await controls.getByRole('tab', { name: 'Build', exact: true }).click()
  await controls.getByRole('button', { name: 'Show toolchain' }).click()
  await expect(consolePanel.getByRole('tabpanel')).toContainText(/latex/i)
  await capture('21-toolchain.png', 'Detected local toolchain availability')
  await page.getByRole('button', { name: /Shortcuts/ }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await capture('22-keyboard-shortcuts.png', 'Keyboard shortcuts reference')
  await closeDialog()
  expect(pageErrors, 'Unhandled browser exceptions').toEqual([])

  const sourceCommit = execFileSync('git', ['rev-parse', 'HEAD'], {
    cwd: repoRoot,
    encoding: 'utf8',
  }).trim()
  const dirty =
    execFileSync('git', ['status', '--porcelain'], {
      cwd: repoRoot,
      encoding: 'utf8',
    }).trim().length > 0
  const capturedAt = new Date().toISOString()
  const healthResponse = await page.request.get('/api/health')
  expect(healthResponse.ok()).toBeTruthy()
  const health: unknown = await healthResponse.json()
  const report = {
    capturedAt,
    sourceCommit,
    workingTreeDirty: dirty,
    viewport: { width: 1600, height: 900 },
    builder: 'mock',
    aiProvider: 'fake',
    job,
    health,
    buildLines,
    browserErrors,
    pageErrors,
    screenshots,
  }
  const instructions = `Run \`npm ci\` once, then \`npx playwright install chromium\`
(\`npx playwright install --with-deps chromium\` on a Linux CI runner).
From the repository root, run:

\`\`\`sh
npm run screenshots
\`\`\`

The command builds/starts the backend and Vite, drives Chromium through the
current UI, builds the Maxwell deck, then stops both services and removes the
disposable fixture copies. Ports **5173** and **4317** must be free; existing
servers are not reused. No API key or real rendering toolchain is required.
It uses the live API with the **mock builder** and **fake offline AI provider**.
The AI proposal is rejected. Fixtures and user projects are not edited.

Only a fully successful capture publishes updated screenshots and reports here.
Failures exit nonzero; Playwright saves a failure screenshot and trace in
\`frontend/test-results/screenshots/\`. Ordinary tests keep their evidence under
ignored \`test-results/\`, not this gallery. Review and commit refreshed artifacts
when wanted; this command never commits or pushes.

On GitHub, the [Refresh screenshots](../.github/workflows/screenshots.yml)
workflow runs this after every merge to \`main\` and commits the result.
`
  const index = `# Current app screenshots

${instructions}
## Latest successful capture

- Captured: ${capturedAt}
- Source commit: \`${sourceCommit}\`
- Uncommitted changes present at capture time: ${dirty ? 'yes' : 'no'}
- Browser: Chromium, 1600 x 900, light and dark themes
- Build: **mock output, not a real LaTeX compile**
- AI: **fake offline provider, not a real model response**

See [latest-run.md](./latest-run.md) for the actual build log and
[latest-run.json](./latest-run.json) for job, toolchain and browser-error details.
The workspace preview before Build all uses the saved fixture output; later
screens show labelled mock output.

| Screenshot | Shows |
| --- | --- |
${screenshots.map(({ file, description }) => `| [${file}](./screenshots/${file}) | ${description} |`).join('\n')}
`
  const log = `# Latest screenshot run

- Captured: ${capturedAt}
- Source: \`${sourceCommit}\` (working tree dirty: ${dirty})
- Command: \`npm run screenshots\`
- Builder: **mock**; no real source compilation was attempted.
- AI: **fake**, offline proposal rejected without modifying source.
- Job: \`${jobId}\`, succeeded.
- Browser console errors: ${browserErrors.length}; recorded verbatim in latest-run.json.
- Unhandled browser exceptions: ${pageErrors.length}.

## Build all log

\`\`\`text
${buildLines.join('\n')}
\`\`\`
`
  // Drop images for views that are no longer captured.
  await rm(path.join(output, 'screenshots'), { recursive: true, force: true })
  await mkdir(path.join(output, 'screenshots'), { recursive: true })
  for (const { file } of screenshots) {
    await copyFile(
      path.join(staging, file),
      path.join(output, 'screenshots', file),
    )
  }
  await writeFile(
    path.join(output, 'latest-run.json'),
    JSON.stringify(report, null, 2) + '\n',
  )
  await writeFile(path.join(output, 'latest-run.md'), log)
  await writeFile(path.join(output, 'README.md'), index)
})
