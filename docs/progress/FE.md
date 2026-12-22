# Frontend progress

## Current milestone

**F0 — SlideForge frontend scaffold**

## Completed

- Added an isolated `frontend/` Vite, React, and TypeScript workspace without changing the legacy root app.
- Added contract-shaped TypeScript types and an in-memory mock API for health and project data.
- Added design tokens and accessible button, field, select, checkbox, badge, status, and keyboard-focus primitives.
- Added workspace and `/kitchen-sink` routes.
- Added Playwright browser tests and a `frontend/check` script.
- Mock mode is visibly labeled in the workspace and kitchen-sink route.

## Verification

Passed in `frontend/` on `slideforge`:

- `npm run lint` — passed.
- `npm run build` — passed; Vite built 21 modules and emitted `dist/`.
- `npm run test` — passed: 3 Playwright Chromium tests.
- `npm run check` — passed end-to-end (lint, build, 3 browser tests).
- F0 screenshots:
  - `docs/progress/screens/f0-workspace.png`
  - `docs/progress/screens/f0-kitchen-sink.png`

Initial Playwright verification required installing Chromium with
`npx playwright install chromium`; the installed-browser rerun passed.

## Unverified

- Live backend API behavior and SSE integration.
- Real LaTeX, Python, Manim, FFmpeg, artifact, export, or render behavior.
