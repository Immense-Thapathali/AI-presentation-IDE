# SlideForge frontend

The frontend follows the SlideForge Build Pack. It defaults to the in-memory mock API. Set `VITE_API_MODE=live` to connect to the backend; the browser uses the Vite proxy by default.

## Stack

React 18, strict TypeScript, Vite, Tailwind CSS, Zustand, CodeMirror 6, pdfjs, Lucide, resizable panels, ESLint, Prettier, Vitest, Testing Library, and Playwright. Inter and JetBrains Mono are self-hosted.

## Commands

- `npm run dev` — Vite on port 5173, with `/api` and `/artifacts` proxied to port 4317.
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

F6 was tested against upstream B3 (`36d2f48`), with API types generated from that checkout's `contract/openapi.yaml`. To regenerate before that version of the contract reaches this branch, run `npm exec -- openapi-typescript <B3-checkout>/contract/openapi.yaml -o src/api/generated/contract.ts`. B3 serves labelled mock PDF/video artifacts, but does not yet implement video verification or live PDF export. The frontend mock uses separate bundled placeholder assets.
