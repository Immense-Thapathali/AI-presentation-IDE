# Current app screenshots

Run `npm ci` once, then `npx playwright install chromium`
(`npx playwright install --with-deps chromium` on a Linux CI runner).
From the repository root, run:

```sh
npm run screenshots
```

The command builds/starts the backend and Vite, drives Chromium through the
current UI, builds the Maxwell deck, then stops both services and removes the
disposable fixture copies. Ports **5173** and **4317** must be free; existing
servers are not reused. No API key or real rendering toolchain is required.
It uses the live API with the **mock builder** and **fake offline AI provider**.
The AI proposal is rejected. Fixtures and user projects are not edited.

Only a fully successful capture publishes updated screenshots and reports here.
Failures exit nonzero; Playwright saves a failure screenshot and trace in
`frontend/test-results/screenshots/`. Ordinary tests keep their evidence under
ignored `test-results/`, not this gallery. Review and commit refreshed artifacts
when wanted; this command never commits or pushes.

On GitHub, the [Refresh screenshots](../.github/workflows/screenshots.yml)
workflow runs this after every merge to `main` and commits the result.

## Latest successful capture

- Captured: 2027-01-02T13:06:51.552Z
- Source commit: `0c7ae61ab3d4c3eef970feb12fd494ec2482d615`
- Uncommitted changes present at capture time: no
- Browser: Chromium, 1600 x 900, light and dark themes
- Build: **mock output, not a real LaTeX compile**
- AI: **fake offline provider, not a real model response**

See [latest-run.md](./latest-run.md) for the actual build log and
[latest-run.json](./latest-run.json) for job, toolchain and browser-error details.
The workspace preview before Build all uses the saved fixture output; later
screens show labelled mock output.

| Screenshot | Shows |
| --- | --- |
| [01-homepage-light.png](./screenshots/01-homepage-light.png) | Homepage, light theme |
| [02-new-project-page.png](./screenshots/02-new-project-page.png) | New project form with the Typst engine selected |
| [03-homepage-dark.png](./screenshots/03-homepage-dark.png) | Homepage, dark theme |
| [04-editor-workspace-light.png](./screenshots/04-editor-workspace-light.png) | Default light workspace: slide thumbnails, preview and slide properties |
| [05-command-buttons-toolbar.png](./screenshots/05-command-buttons-toolbar.png) | Command bar: save, layouts, slide actions, export and presentation |
| [06-ai-assistant-panel.png](./screenshots/06-ai-assistant-panel.png) | Offline fake AI provider: consent, request and proposed diff; not applied |
| [07-build-jobs-mock-output.png](./screenshots/07-build-jobs-mock-output.png) | Successful Build all; mock output |
| [08-build-log-console.png](./screenshots/08-build-log-console.png) | Build log from the actual mock build |
| [09-problems-tab.png](./screenshots/09-problems-tab.png) | Problems and mock-builder diagnostics |
| [10-command-palette.png](./screenshots/10-command-palette.png) | Command palette |
| [11-settings.png](./screenshots/11-settings.png) | Settings dialog |
| [12-export-dialog.png](./screenshots/12-export-dialog.png) | PDF handout export options |
| [13-files-explorer.png](./screenshots/13-files-explorer.png) | Project files explorer |
| [14-editor-workspace-dark.png](./screenshots/14-editor-workspace-dark.png) | Editor workspace, dark theme |
| [15-present-preflight.png](./screenshots/15-present-preflight.png) | Presentation readiness and options |
| [16-presentation.png](./screenshots/16-presentation.png) | Running presentation with mock-built slide |
| [17-presenter-view.png](./screenshots/17-presenter-view.png) | Presenter monitor with current and next slides |
| [18-new-slide-layouts.png](./screenshots/18-new-slide-layouts.png) | New text slide dialog with the layout gallery |
| [19-code-only.png](./screenshots/19-code-only.png) | Code-only editor layout |
| [23-source-editing.png](./screenshots/23-source-editing.png) | Source editing beside the preview, opened with Edit source |
| [20-preview-only.png](./screenshots/20-preview-only.png) | Preview only: slide and properties panels hidden |
| [21-toolchain.png](./screenshots/21-toolchain.png) | Detected local toolchain availability |
| [22-keyboard-shortcuts.png](./screenshots/22-keyboard-shortcuts.png) | Keyboard shortcuts reference |
