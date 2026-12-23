# Frontend progress

**F2–F5: implemented with the frontend mock. F6: live editing verified; live builds blocked at B2. F7: polish applied to the mock workflow; live acceptance remains open.**

## Milestones

- **F0–F1:** React/TypeScript scaffold, Instrument tokens and primitives, `/kitchen-sink`, mock client, welcome and project loading, resizable studio. F0/F1 screenshots are retained under `screens/`.
- **F2:** Nested project files, tabbed CodeMirror with lazy language modes, line gutters, dirty buffers, manual save and autosave. Slides support create, duplicate, confirmed delete, key/button/drag reorder, and built-output thumbnails. Project content remains in memory in mock mode; only preferences and recent paths are persisted.
- **F3:** PDF.js preview with page navigation, video poster/player and low/high quality, verification before final render, stale state, build presets, filtered logs, jobs and cancellation, toolchain readout, and Problems jump-to-source. Mock artifacts are labelled and are not generated from source.
- **F4:** Preflight with build warnings and a depth filter, fullscreen audience route, and a separate synchronized presenter window with current/next output, notes, counter, and timer. Presentation preloads upcoming output and supports overlay navigation, blackout, and jump.
- **F5:** Filtered PDF handout export, live API URL preference, theme/editor settings, command palette, shortcuts, pen, and laser. The mock PDF handout includes labelled placeholders, not a render of project source.
- **F6:** Contract types regenerated from the checked-in OpenAPI YAML. The browser loaded and edited a real fixture through the upstream B2 server (`f2ae1a4`) with `SLIDEFORGE_BUILDER=mock`. The `PUT /api/files` save was re-read from the backend, and the isolated fixture was restored. `GET /api/jobs` and `POST /api/builds` both returned `501 FEATURE_NOT_IMPLEMENTED`. The frontend explains that limitation and disables unsupported controls without blocking source editing. See `contract/requests/fe-002-live-build-acceptance.md`.
- **F7:** Route-level error recovery, keyboard-accessible resize and file navigation, responsive workspace checked at 1100 px, and separate lazy chunks for the PDF worker, editor languages, and presenter routes.

## Verification

`npm run check` in `frontend/` passed: strict TypeScript, ESLint (no warnings), Prettier, 14 Vitest tests across 5 files, Vite production build, and 9 Chromium Playwright tests. The browser cases exercise source saving and diagnostic jump, a video build with verification and final-quality render, PDF export download, and synchronized presenter windows.

New screenshots under `screens/`: `f2-workspace.png`, `f3-problems.png`, `f3-video.png`, `f4-presenter.png`, `f4-presenter-view.png`, and `f5-export.png`.

## Known risks for local debugging

- Root setup remains user-owned. Until `contract/requests/fe-001-root-setup.md` is addressed, run frontend commands in `frontend/`.
- For live development, use `VITE_API_MODE=live` with the Vite proxy to `127.0.0.1:4317`. B2 does not return CORS headers for a browser on another origin. The URL preference requires a reload.
- B2 cannot exercise live build events, artifact previews, video verification, final render, or live export. No real LaTeX, Manim, or FFmpeg render was performed. The bundled mock PDF has one page.
- Chromium covered the workflow on Linux. Screen readers, other browsers, Windows, and the full live accessibility/performance pass remain unverified.
