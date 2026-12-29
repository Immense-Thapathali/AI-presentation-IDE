# Build logs and screenshots

Screenshots and a build log from a local run of the current Kernova Slides app
(`0.3.0-alpha.2`, `main` at `6203310`, captured 2026-12-29 at 1600×900).
Older screenshots under `docs/progress/screens/` were removed.

The app ran with `npm run dev` and `SLIDEFORGE_AI_PROVIDER=fake` (offline AI
test provider). Builds use the **mock builder**: the Maxwell demo slides show
`MOCK BUILD` placeholders after **Build all**, and no real LaTeX compile ran
(pdfLaTeX is not installed on the capture machine). See
[`maxwell-demo-build.md`](./maxwell-demo-build.md) for the log.

| Screenshot | Shows |
| --- | --- |
| [`01-homepage-light.png`](./screenshots/01-homepage-light.png) | Welcome page, light theme |
| [`02-new-project-page.png`](./screenshots/02-new-project-page.png) | Create a project form (Typst engine selected) |
| [`03-homepage-dark.png`](./screenshots/03-homepage-dark.png) | Welcome page, dark theme |
| [`04-editor-workspace-light.png`](./screenshots/04-editor-workspace-light.png) | Editor workspace: slide navigator, LaTeX source, preview, console |
| [`05-command-buttons-toolbar.png`](./screenshots/05-command-buttons-toolbar.png) | Top command bar: Save .pos, Build slide/all, view presets, panels, Present |
| [`06-ai-assistant-panel.png`](./screenshots/06-ai-assistant-panel.png) | AI assistant with disclosure, request and diff review (Accept/Reject) |
| [`07-build-jobs-mock-output.png`](./screenshots/07-build-jobs-mock-output.png) | Jobs tab after Build all, with mock output |
| [`08-build-log-console.png`](./screenshots/08-build-log-console.png) | Build log tab |
| [`09-problems-tab.png`](./screenshots/09-problems-tab.png) | Problems tab |
| [`10-command-palette.png`](./screenshots/10-command-palette.png) | Command palette |
| [`11-settings.png`](./screenshots/11-settings.png) | Settings dialog |
| [`12-export-dialog.png`](./screenshots/12-export-dialog.png) | Export PDF handout dialog |
| [`13-files-explorer.png`](./screenshots/13-files-explorer.png) | Files explorer tab |
| [`14-editor-workspace-dark.png`](./screenshots/14-editor-workspace-dark.png) | Editor workspace, dark theme |
| [`15-present-preflight.png`](./screenshots/15-present-preflight.png) | Presentation preflight dialog |
