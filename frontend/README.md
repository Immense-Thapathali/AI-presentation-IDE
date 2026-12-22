# SlideForge frontend

The isolated F0 frontend uses React, TypeScript, and Vite. It is mock-only until
the backend contract PR is merged and live behavior is implemented and verified.

## Commands

- `npm run dev` — start the frontend on Vite's default port.
- `npm run lint` — lint source and browser tests.
- `npm run build` — type-check and build the app.
- `npm run test` — run Playwright Chromium tests.
- `npm run check` — run lint, build, and browser tests.

## Routes

- `/` — mock workspace with an explicit mock-only watermark.
- `/kitchen-sink` — design tokens and accessible primitives.

Playwright screenshots are captured under `docs/progress/screens/`.
