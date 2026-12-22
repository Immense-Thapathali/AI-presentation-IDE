# Frontend progress

## Current milestone

**F1 — Mock-API workspace** (builds on F0)

## Completed

- Added an isolated `frontend/` Vite, React, and TypeScript workspace without changing the legacy root app.
- Added contract-shaped TypeScript types and an in-memory mock API for health and project data.
- Added design tokens and accessible button, field, select, checkbox, badge, status, and keyboard-focus primitives.
- Added workspace and `/kitchen-sink` routes.
- Added Playwright browser tests and a `frontend/check` script.
- Mock mode is visibly labeled in the workspace and kitchen-sink route.

## Verification

F0 passed (see F1 below for the latest run):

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

## F1 — Mock-API workspace

### Completed

- Contract-shaped types for `Job`, `Diagnostic`, and SSE events (`job.*`, `slide.status`, `diagnostics.updated`, `file.changed`, `project.reloaded`).
- In-memory mock API (`src/services/api.ts`): create, duplicate, delete, and reorder slides; read/write slide source; simulated build jobs with progress and cancel; mock diagnostics; `subscribe()` event stream.
- Workspace UI: slide list actions (two-step delete), source editor, build/cancel, jobs panel, diagnostics panel, structured error banner.
- Mock builds only scan for a `MOCK_ERROR` marker. No LaTeX, Manim, or rendering runs, and all output is labelled mock.

### Verification

- `npm run check` in `frontend/` — lint clean, build passed, 9/9 Playwright tests passed.
- Screenshot: `docs/progress/screens/f1-workspace.png`.

### Unverified / not done

- Live HTTP/SSE client against the backend (waits for the B0 contract to merge and the backend to exist).
- Drag-and-drop reorder (buttons only), PDF/video views, artifact serving.
- Mock event timing is simulated and does not reflect real build behaviour.
