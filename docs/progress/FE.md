# Frontend progress

## Current milestone

**F1 — Welcome, app shell, resizable layout, MockApiClient, project loading**

This branch corrects the frontend to the attached `SlideForge: Two-Agent Build Pack` and keeps work inside `frontend/`, `docs/progress/FE.md`, and `docs/progress/screens/`.

## F0 — completed

- React 18 + strict TypeScript + Vite with Tailwind CSS, Zustand, CodeMirror 6 packages, pdfjs-dist, Lucide, resizable panels, ESLint, Prettier, Vitest, Testing Library, and Playwright.
- PaperOS "Instrument" design direction: Paper/Graphite themes with ink-blue interaction states, verified-only green, amber review states, red failures, neutral successful-but-unverified states, sentence case, 4 px rhythm, 1 px borders, restrained elevation, and `prefers-reduced-motion` support.
- Self-hosted Inter and JetBrains Mono with tabular readouts and WCAG-AA contrast tokens from the PaperOS design system.
- Accessible primitives in `src/ui`: Button, IconButton, Tabs, Tooltip, Dialog, Menu, Toast, Badge, Kbd, Spinner, Skeleton, EmptyState, and SplitPane.
- `/kitchen-sink` renders the complete primitive catalogue in both themes.
- Mock mode is visibly labelled. Bundled mock PDF, MP4, and poster assets are each under 200 KB.
- Contract types are generated from `contract/openapi.yaml` with `npm run generate:api`.

## F1 — completed

- One `ApiClient` contract with `MockApiClient` and `HttpApiClient` implementations; default selection is `VITE_API_MODE=mock`, and the live client can be selected with `VITE_API_MODE=live` later.
- In-memory mock health, project open/create, file and slide API shapes, jobs, progress, cancellation, diagnostics, and SSE-style events.
- Zustand workspace store for loading and mock event updates.
- Welcome screen with recent projects, open-by-path, open-demo, and create-project flows.
- Workspace app shell with keyboard-resizable Slides, center, and Project/toolchain panels. Project loading, selection, toolchain status, loading/empty/error/retry states, and mock-only labels are present.
- Instrument-style status bar shows API mode, project path, slide count, selected slide state, and the explicit mock/no-render condition. Preview output stays on a light paper bench in Graphite mode so figures and future PDF output are never color-inverted.
- Same-tab SPA navigation preserves a just-opened or created mock project without putting project content in local storage.

## Verification

`npm run check` in `frontend/` passed with:

- TypeScript strict check — passed.
- ESLint — passed.
- Prettier check — passed.
- Vitest + Testing Library — 3 files, 6 tests passed.
- Vite production build — passed.
- Playwright Chromium — 9 tests passed.

Screenshots:

- `docs/progress/screens/f0-kitchen-sink.png`
- `docs/progress/screens/f0-workspace.png`
- `docs/progress/screens/f1-welcome.png`
- `docs/progress/screens/f1-workspace.png`

## Not verified

- No live backend request or SSE stream has been exercised. F6 is the intended live-API milestone.
- No LaTeX, Python, Manim, FFmpeg, PDF rendering, video rendering, or artifact serving path is implemented or claimed by the frontend.
- CodeMirror and pdfjs dependencies are installed for their planned F2/F3 use but are not yet mounted in the UI.
- HTTP client response-shape behavior is based on the B0 OpenAPI contract and remains unverified against a running server.

## Known risks for local debugging

- The original branch carried experimental slide-edit/build controls that belonged to later milestones; this correction keeps the visible F1 shell aligned to the Build Pack and leaves those later milestones unfinished.
- Root setup remains user-owned. `contract/requests/fe-001-root-setup.md` requests `/AGENTS.md`, npm workspaces, and root SlideForge scripts; until then, run commands inside `frontend/` rather than at the repository root.
- Vite proxy/live mode assumes the backend listens at `127.0.0.1:4317`; Windows firewall, localhost IPv4/IPv6 behavior, and the future backend process have not been tested.
- The UI is designed down to 1100 px. Smaller screens require horizontal overflow for the resizable studio and remain outside the stated quality target.
- Native file dialogs are unavailable in a browser-only build; F1 uses a path field. The later desktop wrapper may replace it.
- The mock MP4/PDF/poster are deliberately tiny placeholders and should not be used to infer real player or renderer compatibility.
