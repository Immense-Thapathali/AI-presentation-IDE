# Paper OS / Slide - Branch Handoff and Next Improvements

## Branch status

- Branch: `gemini/f2-editor-milestone`
- Current implementation commit: `4751a83` (`feat: integrate Paper OS workspace and MCP terminal`)
- Changes are pushed to `origin/gemini/f2-editor-milestone`.
- No pull request was requested.
- This document records follow-up work. The features below are not implemented
  by this documentation-only change.

## What this branch delivers

### Paper OS and Slide workspace

- Rebranded the source-first presentation product as **Paper OS · Slide**.
- Replaced the earlier prototype experience with a React/TypeScript workspace:
  welcome and project open/create flows, ordered slide and file explorers,
  source editing, slide actions, saved-output previews, and a build console.
- Added Paper OS design tokens, updated logos and browser assets, and added
  theme, settings, command palette, shortcuts, and PDF export surfaces.
- Added separate presentation and presenter-view routes, preflight, keyboard
  controls, notes, timer, blackout, and annotation support.
- Kept mock and live API clients distinct and aligned frontend types with the
  checked-in API contract.

### Backend and rendering toolchain

- Added real single-slide and build-all workflows, including job progress,
  output status, and refresh of generated artifacts.
- Added managed Windows toolchain setup and health reporting for Python,
  Manim, LaTeX, and FFmpeg, plus a real-toolchain smoke test.
- Added explicit mock/real builder selection. Real mode executes project
  sources locally and is not an OS sandbox.
- Updated the demo lecture with LaTeX slides, a Manim coil animation, and
  saved build outputs.

### MCP authoring

- Added project/slide inspection and authoring tools, conflict-aware text writes
  using `expectedHash`, slide ordering, builds, diagnostics, jobs, and verified
  low/high-quality video rendering.
- Added optional `terminal_run`, disabled unless explicitly enabled. It runs
  Bash with the MCP server account's OS permissions; it is not a sandbox.
- Updated MCP docs and tool contracts, and added MCP/server tests.

### Milestone history

In branch order after `main`:

1. `a325e6d` - source editor and slide actions.
2. `83e3032` - real project build-all workflow.
3. `46b721e` - single-slide builds and previews.
4. `43a311c` - slide source navigation.
5. `b4ef6af` - Paper OS project and presentation flow fixes.
6. `4751a83` - Paper OS workspace integration and MCP terminal.

### Verification and agent-created example

- Recorded checks that passed: frontend typecheck, lint, unit tests (18),
  production build, serial E2E (19); backend typecheck, lint, build, and
  targeted MCP tests.
- Known validation caveats from the last recorded full runs:
  - The full backend suite had a real-toolchain timeout and a fixture test
    affected by generated build outputs.
  - The repository-wide frontend format check reported 89 files.
- A separate MCP-driven test project was created outside the repository at
  `%LOCALAPPDATA%\Temp\paper-os-maxwell-agent-20261226`. It contains 10 ordered
  Maxwell-equations slides; nine LaTeX slides built, and the Manim slide was
  reviewed at preview quality and rendered at 3840x2160, 60 fps (8.4 seconds).
  The agent confirmed all four Maxwell equations and no remaining diagnostics.
  This temporary project is not part of the branch and may not persist.

## Next-agent plan

Work through these in order. Keep each implementation focused, add targeted
tests, and update this handoff (or link a durable replacement) with exact
commands and results.

### P0 - Fix and verify the standard development launcher

**Observed issue:** after restoring the lockfile dependencies, the root
`npm run dev` launcher resolved Vite 6.4.6 from the repository root, while the
frontend workspace uses Vite 8.4.6 and `@vitejs/plugin-react` 6.4.0. The
resulting React refresh transform failed with `Missing field moduleType` and
HTTP 500 responses. Starting the frontend's own Vite 8 CLI directly worked.
The launcher is in [`scripts/dev.mjs`](./scripts/dev.mjs).

- Resolve Vite from the frontend workspace (or otherwise make the versions
  used by the launcher and plugin compatible).
- Keep the root `npm run dev` workflow, backend health wait, API proxy, and
  live/mock mode behavior reliable.
- Verify from a clean dependency install that the documented root command
  starts both services; `/src/main.tsx` must return 200, the browser must show
  the live workspace, and the console must have no startup errors.

### P1 - Close the MCP visual feedback loop

Start with `render_preview` and structured diagnostics; together they should
let an agent build, inspect the actual output, and fix it without scraping long
logs or resorting to `terminal_run`.

#### `render_preview`

- Add an MCP tool that renders a selected built slide as an image, and can
  return a small, bounded set of representative frames for a video slide.
- Return an agent-consumable image plus structured metadata (slide id, output
  version, dimensions, and frame timestamps where applicable).
- Read only existing build output or invoke the real builder using established
  safety rules; define explicit size, frame-count, and timeout limits.
- Reject stale/missing/failed output clearly rather than returning a
  success-shaped placeholder.
- In mock mode, clearly report that visual rendering is unavailable.
- Test text and video output, missing and stale output, limits, and mock mode.

#### Structured diagnostics

- Return stable structured items with severity, source file, line/column when
  available, message, and a short relevant source excerpt.
- Normalize useful LaTeX and Manim errors and include overfull-box warnings.
- Preserve useful raw-log access, but do not require an agent to parse dozens
  of log lines for routine failures.
- Report unsupported validation in mock mode explicitly.
- Test parser edge cases, missing source locations, warnings, and real/mock
  capability reporting.

### P1 - Keep video contained in the preview

- Constrain video and poster rendering to the preview pane; preserve the
  output's aspect ratio and use `object-fit: contain`.
- Ensure controls, captions, and quality/verification actions remain usable
  without pushing the workspace outside its panel or viewport.
- Test portrait, landscape, and high-resolution videos at narrow and wide
  preview sizes. No video may resize the editor, explorer, or build console.
- Relevant starting point: [`PreviewPane.tsx`](./frontend/src/features/output/PreviewPane.tsx).

### P2 - Safer, more efficient MCP authoring tools

- **`edit_file`:** exact-text replacement guarded by required `expectedHash`;
  reject ambiguous matches, stale hashes, and paths outside the project root.
- **`add_asset`:** import image/diagram assets with allowlisted types, size
  limits, safe project-relative names, and no path traversal.
- **`search_files`:** bounded search over project text sources, returning
  project-relative paths and line numbers while excluding generated/build
  directories and binary files.
- **Undo/checkpoints:** snapshot before edits and deletes; add explicit restore
  behavior and tests. Do not rely on model-supplied `confirm: true` as the only
  protection for destructive changes.
- Update MCP schemas, contracts, docs, and tests together. Preserve
  `expectedHash` conflict handling and surface tool errors explicitly.

### P2 - Desktop application wrapper

- Compare **Tauri and Electron** for the existing React frontend plus local
  Node backend, toolchain subprocesses, filesystem access, signing, updates,
  installer size, and Windows-first support.
- Record the choice and threat model in a short architecture decision before
  building the wrapper.
- Package the backend and managed toolchain intentionally; do not assume a
  browser development server or arbitrary system binaries exist in the
  installed app.
- Verify project permissions, process lifecycle, logs, upgrades, and a
  production build on Windows before claiming desktop support.

### P2 - Continue UI refinement

- Keep the Paper OS design system and the source-first Slide workflow.
- Prioritize a real-user pass over welcome/open/create, editing and autosave,
  rebuild/preview, video preview, presenter, and export flows.
- Improve responsive layout, keyboard/focus behavior, empty/error/loading
  states, and clear live/mock capability labels.
- Add focused regression tests for each changed user-visible behavior; avoid
  broad redesign without measured usability evidence.

### P3 - Clean up repository/workspace organization

- Review root-level screenshots and move retained product evidence into
  `docs/progress/screens/` with descriptive names and links; remove duplicate
  screenshots only after checking references.
- Audit tracked build outputs, local example projects, test results, caches,
  and ignored workspace artifacts. Decide explicitly which generated outputs
  are useful fixtures and which should be regenerated or ignored.
- Specifically inspect `.playwright-mcp/`, `frontend/dist/`,
  `frontend/test-results/`, `frontend/tsconfig.tsbuildinfo`, and dependency
  directories; remove only disposable artifacts, never installed dependencies
  or user data as part of an unreviewed cleanup.
- Keep canonical fixtures and reproducible tests; do not delete user data or
  tracked assets without confirming their role.
- Align stale progress-board text with the current branch and avoid leaving
  machine-specific paths or ephemeral Temp-project claims as durable setup
  instructions.

## Handoff rules

- Start from the latest branch state and inspect `git status` before changes.
- Do not treat the temporary Maxwell deck as committed sample content.
- Keep `SLIDEFORGE_BUILDER=real` limited to trusted projects; real builds and
  optional Bash execution run locally without OS-level sandboxing.
- Run focused tests first, then the relevant frontend/backend checks. Report
  timeouts and pre-existing failures rather than hiding them.
- Do not force-push or rewrite commits. This branch has already been pushed;
  the user explicitly requested no PR.
