# SlideForge frontend

The isolated frontend follows the SlideForge Build Pack. It currently targets F1 and defaults to the in-memory mock API. `VITE_API_MODE=live` selects `HttpApiClient`, but live backend integration is intentionally deferred to F6.

## Stack

React 18, strict TypeScript, Vite, Tailwind CSS, Zustand, CodeMirror 6, pdfjs, Lucide, resizable panels, ESLint, Prettier, Vitest, Testing Library, and Playwright. Inter and JetBrains Mono are self-hosted.

## Commands

- `npm run dev` — Vite on port 5173, with `/api` and `/artifacts` proxied to port 4317.
- `npm run typecheck` — strict TypeScript check.
- `npm run lint` / `npm run format:check` — code quality checks.
- `npm run generate:api` — regenerate types from `contract/openapi.yaml`.
- `npm run test:unit` — Vitest and Testing Library.
- `npm run test:e2e` — Playwright Chromium tests and screenshots.
- `npm run check` — complete frontend validation.

## Routes

- `/` — Welcome, recent projects, open/create a mock project.
- `/workspace` — F1 resizable app shell with project loading.
- `/kitchen-sink` — every F0 primitive in dark and light themes.

The bundled PDF, MP4, and poster in `src/assets/mock/` are placeholders; no real slide, render, or build output is claimed.
