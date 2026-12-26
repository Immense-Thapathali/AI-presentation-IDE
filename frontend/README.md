# Paper OS · Slide

This is the Slide workspace within Paper OS. It uses the in-memory mock API for isolated frontend tests. `npm run dev` from the repository root connects the workspace to the local backend and toolchain; set `SLIDEFORGE_BUILDER=mock` to use simulated builds.

## Stack

React 18, strict TypeScript, Vite, Tailwind CSS, Zustand, CodeMirror 6, pdfjs, Lucide, resizable panels, ESLint, Prettier, Vitest, Testing Library, and Playwright. Inter and JetBrains Mono are self-hosted.

## Commands

- `npm run dev` — Vite on port 5173, with `/api` and `/artifacts` proxied to the local backend on port 4317.
- `npm run typecheck` — strict TypeScript check.
- `npm run lint` / `npm run format:check` — code quality checks.
- `npm run generate:api` — regenerate types from `contract/openapi.yaml`.
- `npm run test:unit` — Vitest and Testing Library.
- `npm run test:e2e` — Playwright Chromium tests and screenshots.
- `npm run test:e2e:live` — opt-in Chromium acceptance against a running local B3+ backend in mock-builder mode. Use a disposable copy of the demo fixture.
- `npm run check` — complete frontend validation.

## Routes

- `/` — Welcome, recent projects, open/create a project.
- `/workspace` — source editor, built-output preview and build console.
- `/kitchen-sink` — every F0 primitive in dark and light themes.
- `/present` and `/presenter-view` — fullscreen presentation and synchronized second window.

## Live acceptance

Start the backend on port 4317 with `SLIDEFORGE_BUILDER=mock`, using its `serve` command and a disposable demo fixture. Set `VITE_DEMO_PROJECT_PATH` if the fixture is not at `../fixtures/demo-lecture` relative to the backend process. Set `SLIDEFORGE_LIVE_DISPOSABLE=1` before running `npm run test:e2e:live` in `frontend/`; the test saves source and writes build artifacts. It launches its own frontend server but does not start the backend. Leave the base URL blank to use the proxy unless the server allows cross-origin requests. See [`tests-live/README.md`](tests-live/README.md) for screenshot capture.

The generated API types are sourced from this repository's `contract/openapi.yaml`. The frontend mock uses bundled placeholder assets; real builds, rendering, verification, and export use the connected local backend.
