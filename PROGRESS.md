# Present Studio — Parallel Development Progress

This is the shared status board. Detailed logs are kept separately so the two agents do not overwrite each other's updates.

- Copilot guide: guide.md
- Gemini guide: GEMINI.md
- Copilot work log: progress/COPILOT.md
- Gemini work log: progress/GEMINI.md

## Working agreement

1. Copilot owns backend/engine files as defined in guide.md.
2. Gemini owns frontend files under src/ as defined in GEMINI.md.
3. Neither agent edits the other's owned files or guide.
4. Both agents may read the entire repository.
5. Each agent commits to its own branch and opens a PR. Do not force-push.
6. Before starting a new milestone, fetch the latest main branch and inspect the other agent's latest progress log.
7. Record completed work only after implementation and tests. Include commit/PR links, exact files, commands, results, and known limitations.
8. If a cross-boundary change is needed, write a request here first. The owner of the affected files implements it.
9. Once both milestones are available, compare the actual API/data contracts, integrate, run full validation/build, and update this board.
10. Do not claim the agents have communicated or merged until there is a recorded handoff/PR review.

## Current consolidation status — 2026-12-26

### Phase and decisions

- The designated Paper OS baseline is `gemini/f2-editor-milestone`; its source
  is being consolidated onto `main` without rewriting history.
- All 14 inspected branch tips have verified `archive/<branch>` tags. The 13
  non-main remote branches have been deleted after CI passed; `main` is the
  only remaining remote branch.
- Real project source is arbitrary code. `npm run dev` now defaults to labeled
  mock output; real builds remain an explicit opt-in for trusted projects.
- The existing Paper OS design system and screens are retained rather than
  replacing them with the incompatible earlier SlideForge UI architecture.
- In-app chat remains out of scope; external coding agents use the MCP server.

### Branch disposition

| Branches | Decision |
|---|---|
| `be/mcp`, `be/p1-hardening`, `be/p2-workspace-frontend`, `ci/secure-release-pipeline`, `fix/lockfile-windows` | Already contained in the latest `main` history. |
| `gemini/f2-editor-milestone` | Product baseline and application work merged to `main`; its tip remains in the archive tag. |
| `ci/full-stack-pipeline` | Its earlier pipeline changes are superseded by the newer hardened workflow from `main`. |
| `fe/f1-build-pack`, `fe/f6-live-build`, `fe/f7-polish`, `slideforge` | Earlier, incompatible SlideForge UI implementation; its accessibility, responsive, live-build, presenter, and export behavior is covered in the Paper OS baseline by its own implementation and tests. Preserve branch tips in archive tags. |
| `integration`, `integration-m5` | Divergent full-stack implementation with different frontend/API structure; do not merge wholesale. Preserve tags; baseline includes source editing, real builders, diagnostics, presenter, MCP authoring/preview, and corresponding tests. |
| `main` | Keep as the sole final remote branch. |

### Audit and verification evidence

- Inspected all 14 branch tips, all pull requests, recent workflow runs, branch
  protection flags, baseline guides, and both branch progress logs.
- PR #9 was automatically closed when its superseded `fe/f7-polish` head was
  deleted; the branch tip remains available as `archive/fe/f7-polish`.
- CI exposed missing Playwright installs, Windows line-ending mismatches,
  delivery-package metadata validation, and Windows tool argument paths. The
  fixes are on `main`; run `51988742617` (CI, delivery, and attestation) and
  run `51988742656` (Windows managed toolchain) both passed on `c746387`.
- All 14 archive tags remain after branch cleanup; the remote now has only
  `main`.
- `npm ci` completed with 0 reported vulnerabilities. `npm audit
  --audit-level=high` reported 0 vulnerabilities.
- `npm run check` passed after integration: backend 64 passed/1 toolchain-
  dependent skip, frontend 28 unit tests, production build, and 20 Chromium
  E2E tests.
- Live mock-mode acceptance passed against a disposable project: HTTP/SSE,
  source save, clean-buffer refresh, dirty-buffer conflict resolution,
  hash-guarded writes, deletion recovery, PDF build/preview, presenter
  synchronization, and video output. The harness requires an explicit
  disposable project path to avoid modifying the checked-in fixture.
- The local launcher returned `builderMode: mock` with no opt-in environment
  value. The Windows x64 managed toolchain smoke passed in GitHub Actions;
  macOS toolchain execution was not run.

## UI refinement and cross-platform toolchain — 2026-12-27

- **UI redesign:** two parallel UI agents redesigned the app. One covered the
  shell and design system: tokens, primitives, top bar, welcome page, command
  palette and dialogs. The other covered the slide navigator, editor, preview
  stage, build console and presenter. An Opus review then found 15 problems:
  undefined tokens, colliding tab styles, focus-ring and border contrast below
  WCAG AA, a clipped export footer, a fixed-height console, repeated status
  labels, select boxes missing their arrow, thumbnails not filling the panel,
  and duplicated components. All 15 are fixed.
- **Console and tabs:** the console now has a keyboard-resizable splitter and a
  hide/reopen toggle, and its size is saved. Tabs come in `underline` and
  `segmented` variants. All modals share one `.surface-dialog` style.
- **Known UI gaps:** horizontal pane widths are not saved across reloads. Log
  lines have no timestamps.
- **Managed toolchain:** now covers Linux x64, macOS arm64 and macOS x64, in
  addition to Windows x64. It uses pinned uv 0.14.0 and TinyTeX 2026.12.04,
  with SHA-256 checksums taken from the official releases. See
  `docs/TOOLCHAIN.md` for each platform's native prerequisites.
- **Toolchain CI:** the `Managed toolchain` workflow (replacing the
  Windows-only one) passed on `ubuntu-latest`, `macos-15-intel` and
  `windows-latest` (run `52041381049`). The Apple silicon job was still
  waiting for a GitHub runner, so macOS arm64 is not yet verified.
- **Local checks:** `npm run check` passed after merging: 66 backend tests
  (1 skipped locally because it needs the toolchain), 29 frontend unit tests,
  the production build and 21 Chromium E2E tests.
- **Real-render acceptance:** the managed Linux toolchain passed the PDF/DVI,
  854×480 Manim, WebM conversion and decode smoke tests. The live browser app
  then rebuilt all six checked-in lecture slides in explicit real mode; the
  screenshots show actual LaTeX output and Manim video, not labelled mock
  output. The temporary 7.6 GB toolchain installation was removed afterward.
- **Linux desktop package:** the Electron wrapper now starts its own local
  backend and static/API proxy, seeds writable demo projects under Electron
  user data, and builds a Linux x64 AppImage with `npm run desktop:build`. The
  unpacked app and AppImage passed the renderer, backend and demo-project
  smoke test. The AppImage intentionally defaults to mock output and does not
  bundle the separately licensed managed toolchain.
- **Release hygiene:** `npm audit` reports zero vulnerabilities after pinning
  the packager and patched transitive `minimatch`, `semver`, and `tar`
  versions. The packager is `electron-builder` 26.18.0.

## Baseline audit — 2026-12-21

### Present in the inspected main branch
- React 18 + TypeScript + Vite editor.
- Basic slide list, canvas, inspector, notes, add-slide, JSON export, and presentation navigation.
- Vite local project bridge with project, asset, and SSE endpoints.
- Five persisted slide JSON files plus project/theme/symbol manifests.
- Read-only MCP server with five inspection/validation tools.
- CLI project validator.

### Gaps verified during inspection
- Browser fallback data has three slides, while the persisted project contains five.
- The frontend does not subscribe to the SSE endpoint.
- MCP tools are read-only.
- UI editing and slide-management features are incomplete.
- The validator currently focuses primarily on deck/slide content; broader manifest/theme/symbol validation is still needed.
- No actual Manim/Matplotlib/FFmpeg rendering pipeline or Playwright visual QA was found in the inspected files.

### Parallel work allocation

| Workstream | Owner | Status |
|---|---|---|
| Filesystem bridge correctness, safe persistence | Copilot | In progress |
| Validator and engine tests | Copilot | Implemented; CI result pending |
| MCP inspection hardening and rendering/QA design | Copilot | Pending |
| React editor, slide interactions, editing tools | Gemini | Not started |
| SSE client, external-edit conflict UX | Gemini | Waiting for backend contract confirmation |
| UI tests and responsive/accessibility pass | Gemini | Not started |
| Integration and end-to-end verification | Both; Copilot coordinates | Pending |

## Shared contract requests

The toolchain health contract was updated in this worktree: REST `ToolStatus`
now includes `state` and `error`; generated frontend types and mocks match the
OpenAPI schema. No other-agent acknowledgment or merge is claimed; review this
change during integration. Propose other changes here with:
- Requesting agent
- Existing behavior
- Required behavior and exact request/response shape
- Reason and compatibility impact
- Acknowledgement from the owning agent

### Accepted for this integration — file-save conflict handling

- Requesting agent: Paper OS integration.
- Existing behavior: `GET /api/files` returns `expectedHash`, and `PUT
  /api/files` accepts it, but the UI does not send it and cannot update its hash
  after a save. Dirty buffers ignore external changes without a conflict
  prompt. The live acceptance test can target the checked-in demo if its path
  is omitted.
- Required behavior: UI writes send the last-read `expectedHash`; successful
  writes return the new `expectedHash`; stale writes return the existing
  contract's `CONFLICT` error. `expectedHash: null` asserts that a file does
  not exist for safe recreation. The editor detects changes to open files,
  reloads clean buffers, preserves dirty buffers, and requires an explicit
  reload-or-keep decision before saving. Live E2E requires a disposable
  project path.
- Reason/compatibility: avoid silent source loss when an external MCP editor
  writes the project. The new response field is additive; existing requests
  without hashes remain accepted.
- Acknowledgement: implemented as part of this main-branch consolidation.

## Integration log

### Copilot milestone — 2026-12-21
- Expanded the project validator and added regression tests.
- Fixed SSE event framing in the Vite bridge.
- Added CI for tests, project validation, and production build.
- See [Copilot work log](./progress/COPILOT.md) for commit references and test status. CI result was not yet visible when recorded.

Gemini UI implementation has not yet been confirmed in the shared progress log. Update this section only after inspecting actual commits.

### Copilot — Windows managed toolchain
- Added a pinned Windows x64 per-user toolchain setup and health reporting.
- PDF, Manim, and FFmpeg smoke tests passed locally; REST health reported all
  managed tools ready while builder mode remained mock.
- Added explicit opt-in real builders for LaTeX slides/figures, Matplotlib,
  Manim, and video posters; the checked-in demo integration test passes.
- Connected the workspace's Build all action to the backend job API, with
  progress polling and refreshed slide statuses. A real-mode build of all six
  demo slides completed successfully.
- See [Copilot work log](./progress/COPILOT.md) for measured footprint,
  commands, CI, and remaining limits. macOS/Linux packaging is still pending.
