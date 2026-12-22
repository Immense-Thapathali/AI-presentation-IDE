# Frontend progress

**F0–F5: mock workflow verified. F6: live B3 workflow verified with the backend mock builder. F7: final accessibility and polish pass pending.**

## Milestones

- **F0–F1:** React/TypeScript scaffold, Instrument tokens and primitives, `/kitchen-sink`, mock client, welcome and project loading, resizable studio. F0/F1 screenshots are retained under `screens/`.
- **F2:** Nested project files, tabbed CodeMirror with lazy language modes, line gutters, dirty buffers, manual save and autosave. Slides support create, duplicate, confirmed delete, key/button/drag reorder, and built-output thumbnails. Project content remains in memory in mock mode; only preferences and recent paths are persisted.
- **F3:** PDF.js preview with page navigation, video poster/player and low/high quality, verification before final render, stale state, build presets, filtered logs, jobs and cancellation, toolchain readout, and Problems jump-to-source. Mock artifacts are labelled and are not generated from source.
- **F4:** Preflight with build warnings and a depth filter, fullscreen audience route, and a separate synchronized presenter window with current/next output, notes, counter, and timer. Presentation preloads upcoming output and supports overlay navigation, blackout, and jump.
- **F5:** Filtered PDF handout export, live API URL preference, theme/editor settings, command palette, shortcuts, pen, and laser. The mock PDF handout includes labelled placeholders, not a render of project source.
- **F6:** Regenerated API types from the upstream B3 OpenAPI contract. The live frontend opens the six-slide fixture, saves and re-reads source, follows REST/SSE job progress, and consumes saved metadata for artifact provenance, overlays and video quality. It resynchronizes the project and jobs after an event-stream reconnect.
- **F7:** Existing foundation includes route-level error recovery, keyboard-resizable panels, file navigation at 1100 px, and lazy chunks for PDF.js, editor languages and the presenter. Final audit is pending.

## Verification

`npm run check` in `frontend/` passed: strict TypeScript, ESLint, Prettier, 18 Vitest tests across 7 files, Vite production build, and 9 mock Chromium tests.

`npm run test:e2e:live` passed against upstream B3 (`36d2f48`) with `SLIDEFORGE_BUILDER=mock` and a fresh, disposable fixture. The browser verified the source save by reading it back, observed queued/running/succeeded jobs over real SSE, read a watermarked three-page PDF and navigated its overlays, entered fullscreen with notes and a running timer, synchronized a second presenter window, and played the backend's low-quality MP4. No authored slides were rendered with LaTeX or Manim.

F6 screenshots: `screens/f6-live-overlays.png`, `screens/f6-live-presenter-view.png`, and `screens/f6-live-video.png`. F0–F5 screenshots remain in the same directory.

**BLOCKED on B5/B6:** B3 returns `501 FEATURE_NOT_IMPLEMENTED` for video verification and PDF export. A final-quality live render requires verification. The same flows pass in the frontend mock. See `contract/requests/fe-002-live-build-acceptance.md`.

## Known risks for local debugging

- Root setup remains user-owned. Until `contract/requests/fe-001-root-setup.md` is addressed, run frontend commands in `frontend/`.
- For live development, use `VITE_API_MODE=live` with the Vite proxy to `127.0.0.1:4317`. B3 does not return CORS headers for a browser on another origin. The URL preference requires a reload.
- The live test modifies the demo it opens; use a disposable copy and opt in with `SLIDEFORGE_LIVE_DISPOSABLE=1`. The frontend mock's bundled PDF has one page; B3's mock builder generates overlay pages.
- Chromium covered the workflow on Linux. Screen readers, other browsers and Windows remain unverified.
