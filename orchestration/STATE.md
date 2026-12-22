# STATE (updated 2026-12-22)

## Audit (M0)
- main = 836dee6 (PR5 backend+MCP, PR6 hardening, PR7 CI merged). Confirmed via gh.
- PR8 (workspace frontend): conflicts with main resolved by merging main into be/p2-workspace-frontend
  (ci.yml rewritten for root workspace; backend-ci.yml folded in as Windows job). Local `npm run check` green.
- PRs 1-3 (old stacked frontend F0-F7) still open; reviewed in M1 below (not merged/ported — see
  `orchestration/DECISIONS.md`).
- CI: every new run on PR8 and main is `action_required` -> owner must approve in Actions tab. Not bypassable.

## M1/M3 — slide workspace: sidebar, file tree, editor, preview, console (this session)
- Reviewed `fe/f1-build-pack`, `fe/f6-live-build`, `fe/f7-polish`: incompatible architecture
  (separate `src/pages`/`src/store`, different tsconfigs). Decided not to port; kept the single
  F0/F1 tree and extended it in place. Decision logged in `orchestration/DECISIONS.md`.
- Implemented against the live mock-mode backend (`npm run dev`), no new mocks beyond the
  existing `MockApiClient` test double:
  - Slide sidebar (`panels/SlideList.tsx`): status badges, keyboard nav, poster thumbnails.
  - File tree (`panels/FileTree.tsx`): recursive, accessible, opens files into editor tabs.
  - Code editor (`editor/CodeEditor.tsx`, CodeMirror 6, lazy-loaded): Python/LaTeX
    highlighting, lint markers from diagnostics, Ctrl/Cmd+S save with client-side SHA-256
    `expectedHash`, conflict dialog on hash mismatch (409 `CONFLICT`).
  - Preview pane (`panels/PreviewPane.tsx`): lazy-loaded pdfjs-dist PDF render for text
    slides, `<video>` + poster for video slides, stale/failed banners.
  - Build console (`panels/Console.tsx`): build log (capped at 400 lines) via SSE, Problems
    list (click → jump to file/line), Jobs list (progress + cancel), Toolchain status.
- Verification: `npm run check` (backend + frontend: typecheck/lint/build/tests) green;
  `npm run test:e2e --workspace @slideforge/frontend` green (3 Playwright specs, incl. a new
  open→edit→save→build→jobs-console flow against the live backend); 17 Vitest unit/integration
  tests green, including a new diagnostic "problem jump" integration test (mock-mode never
  produces real build diagnostics by design, so this is covered at the integration level, not e2e).
- Not yet done: slide CRUD actions (new/duplicate/delete/reorder) beyond selection — out of
  this session's milestone scope (sidebar/editor/preview/console), "New slide" currently shows
  a "coming soon" toast.

## Branches
- be/p2-workspace-frontend (PR8, awaiting CI approval)
- integration (stacked on PR8; all further work lands here until CI can run)

## Next
- M4 presenter -> M5 real builders -> M6 Manim/export -> M7 polish.

## Blocked
- Merging anything to main: CI approval required.

