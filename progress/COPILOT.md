# Copilot Work Log

**Owned area:** SlideForge backend, shared contract, CI and project progress.

## Current status
- [x] Repository audit and ownership split.
- [x] Expanded project validator to cover manifests, theme, symbols, slide files, element data, and assets.
- [x] Added validator regression tests.
- [x] Fixed SSE event framing in the Vite bridge.
- [x] Added GitHub Actions checks for tests, validation, and production build.
- [x] Complete P1 implementation and local backend verification.
- [x] Inspect passing P1 Ubuntu/Windows CI and merge PR #6 into `main`.
- [x] Complete P2 root workspaces, legacy archive, and frontend F0/F1 foundation.

## Work entries

### 2026-12-21 — Repository audit and agent handoff
- Inspected README.md, package.json, CHANGELOG.md, vite.config.ts, engine/README.md, engine/mcp-server.mjs, engine/validate-project.mjs, project manifests, theme, symbols, and five slide JSON files.
- Confirmed baseline: React/Vite UI, local project bridge, read-only five-tool MCP server, CLI validator, five-slide persisted deck.
- No code implementation or tests claimed in this entry.

### 2026-12-21 — Validator, SSE, and CI milestone
- Updated `engine/validate-project.mjs` to check required project files, JSON object shapes, manifest metadata, theme color tokens, symbol IDs, slide IDs/directories, slide JSON, element IDs/types/geometry, and local image asset references.
- Added `engine/validate-project.test.mjs` with cases for a valid project, missing required file, path traversal, duplicate IDs, and malformed JSON.
- Fixed the Vite SSE response delimiters so events are sent with actual newline framing rather than literal backslash-n characters.
- Added `.github/workflows/ci.yml` to run validator tests, starter-project validation, and the production build on pushes and pull requests.
- Commits: validator `03e2c1c`; tests `9e7c040`; SSE fix `568b7ac`; CI `c2d4c18`.
- Validation status: code and workflow are pushed. GitHub Actions had not returned a visible run at the time of this update; do not treat tests/build as passed until a run is inspected.
- Remaining limitation: filesystem bridge write safety and external-edit conflict handling still need a dedicated milestone.

## P1 — Backend hardening and CI

### Done

- Added `docs/FRONTEND_SPEC.md` from the frontend section of the build pack for
  later frontend milestones.
- Routed MCP reads and listings through the project storage layer and added an
  ESLint import guard that forbids direct filesystem imports outside storage.
- Bound video verification to the named scene path, scene content and scene
  class; stale renders cannot be verified and queued high-quality jobs recheck.
- Kept automatic builder selection in mock mode until real builders exist, and
  report the active mode reason through REST and MCP health.
- Added backend Ubuntu/Windows Node 20 CI and regression coverage for symlink
  denial, concurrent writes, cancelled child processes and interrupted atomic
  writes.

### Verification

- `npm run check` in `backend/` passed typecheck, lint (including the full-source
  filesystem-import guard), build and all 43 Node tests:
  `# tests 43`, `# pass 43`, `# fail 0`, `# skipped 0`.
- In-process MCP and REST tests prove symlink reads/writes are rejected;
  concurrent MCP writes leave one complete payload.
- Video tests cover stale source, renamed scene, changed scene class, queued
  high-render revalidation, and low → verify → high mock rendering.
- A child-process cancellation test waits for process exit; atomic-write
  process crash after temp write leaves the previous file intact.
- Auto builder mode remains `mock` even when every tool is reported present.

### Not verified and why

- P1 GitHub Actions run 51013228061 passed on both Ubuntu and Windows; local execution here is Linux.
- Real builder and OS-specific symlink paths are outside P1.
- Windows symlink creation may be skipped when the host denies it; skip
  messages identify the reason.

### Known risks for local debugging

- Windows CI may skip symlink tests where the host denies symlink creation;
  those skips include a visible reason.
- At P1 completion, real LaTeX and Manim project builders were not implemented;
  they were added in the subsequent Windows toolchain work below. Auto mode
  intentionally remains on mock.

## P2 — Root workspace, legacy archive, frontend foundation (F0 and F1)

### Done

- Added root npm workspaces for `backend` and `frontend`, cross-platform root
  scripts, and a Node launcher that builds the backend, copies the demo fixture
  to a temporary directory, starts mock backend on port 4317, waits for health,
  then starts the live-API frontend on port 5173. Temporary project data is
  removed when the dev processes stop.
- Moved the retired Present Studio source, engine, fixture project, Vite setup,
  and related configuration into `legacy/`; documented that it is archived.
  Updated the existing CI workflow to run root checks on Ubuntu and Windows,
  without running legacy checks.
- Added the React/strict-TypeScript frontend foundation, API client interface
  with HTTP and mock implementations, design tokens and themes, accessible UI
  primitives, kitchen sink, welcome page, resizable shell, command palette
  skeleton and generated OpenAPI types.
- Added live-backend Playwright coverage and screenshots for welcome and shell
  in both themes under `docs/progress/screens/`.
- Updated MCP setup guidance to use a copy of the demo, documented that mock
  builds do not validate LaTeX or Manim, added VS Code `servers` configuration,
  and covered the `read_file` SHA-256 → `write_file.expectedHash` workflow.
- Fixed ffmpeg toolchain detection to use the executable's supported
  `-version` flag. The local MCP stdio smoke test exposed that
  `ffmpeg --version` fails on the available Linux ffmpeg.
- Marked `contract/requests/be-001.md` done. The repository had no root
  `AGENTS.md`; P2 required leaving shared rules and other contract files
  unchanged, apart from the requested completion note.

### Verification

- `npm ci` completed with 508 packages added and zero reported vulnerabilities.
- `npm run check` passed backend typecheck, lint, build and 43 tests; frontend
  typecheck, 10 tests and production build also passed.
- `npm run test:e2e --workspace @slideforge/frontend` passed 2 Playwright tests
  through the root dev launcher. The test confirmed the live backend returned
  the six-slide demo and reported mock builder mode.
- `npm audit --audit-level=high` reported zero vulnerabilities.
- Placeholder PDF, MP4 and poster assets are all smaller than 200 KB.

### Not verified and why

- P2 GitHub Actions on Ubuntu and Windows have not run yet; inspect both before
  merging the P2 pull request.
- Native Windows execution was not available locally. The CI matrix is the
  required Windows verification.

### Known risks for local debugging

- At P2 completion, real project builders were not implemented; mock output
  was placeholder output and did not validate those sources. The later
  real-builder work is documented below.
- The frontend is limited to P2 F0/F1; editing, preview, presenter and export
  workflows are reserved for later milestones.
- Windows process shutdown, filesystem path handling and symlink behavior still
  require the P2 Windows CI run and user testing.

## Windows managed toolchain milestone

### Done

- Added a per-user Windows x64 setup with hash-verified uv and TinyTeX release
  archives, uv-managed CPython 3.13.18, hash-locked Manim/PyAV/ManimPango/
  Matplotlib/pypdf dependencies, and the app-bundled FFmpeg.
- Installed the required TinyTeX packages for Manim `MathTex`; setup updates
  TinyTeX's package manager before installing them.
- Added offline idempotency verification and real-output PDF, Manim, and FFmpeg
  smoke tests. The smoke test covers paths with spaces and non-ASCII characters.
- Updated REST/MCP health reporting and generated frontend API types to report
  tool states and diagnostics. The backend still deliberately selects mock
  builders by default; arbitrary project source is not executed in mock mode.
- Added Windows toolchain CI and setup documentation. Cross-platform packaging
  remains a later milestone; the supplied multi-OS script was reviewed but not
  adopted because it uses floating, unverified dependencies.

### Verification

- `npm run toolchain:setup -- --offline` passed.
- `npm run toolchain:smoke` passed: PDF text/page count, 854x480 Manim render
  with `Text` and `MathTex`, and VP9 WebM conversion plus full decode.
- Rebuilt backend `/api/health` reported Python 3.13.18, Manim 0.22.1, TeX Live
  2026, and bundled FFmpeg as ready; builder mode remained mock.
- `npm run check` passed 41 backend tests and 11 frontend tests. Three existing
  Windows symlink cases were skipped because the account lacks symlink rights.
- The successful setup measured 1,363.8 MiB including uv's cache and 1,442.7
  MiB including bundled FFmpeg. The 44.6-second setup measurement reused the
  previously downloaded release archives.

### Known limitations

- The additional TeX Live package revisions come from TinyTeX's configured
  repository and are not individually version-locked in this milestone.
  `tlmgr` reported that this repository was not verified because GPG was
  unavailable; package-manager updates are not independently hash-pinned.
- This is a managed local install, not an offline distributable or a macOS/Linux
  bundle. Public redistribution still needs licensing review.
- Real builds require explicit opt-in and Python source is not OS-sandboxed.

## Explicit real builders

### Done

- Added explicit real-mode builders for LaTeX slides and figures, Matplotlib
  figures, Manim scenes, and FFmpeg-generated video posters. Mock remains the
  default; unavailable tools fail clearly instead of silently falling back.
- Kept subprocess environments constrained while preserving the original
  Windows `USERPROFILE`, which is required for TinyTeX to exit cleanly.
- Connected the frontend Build all action to the live build/job API, displaying
  progress and refreshing slide statuses at completion.
- Fixed builds for text slides without a figures directory by creating the
  temporary output figures directory before collecting generated figures.

### Verification

- The real-builder integration test passed for the demo's TikZ PDF, Matplotlib
  PNG, Manim MP4, and poster. A regression test also checks missing-tool errors.
- The workspace Build all action completed all six demo slides in real mode;
  the output included five PDFs, the TikZ PDF, Matplotlib PNG, Manim MP4, and
  video poster. All six slides reported `ready`.
- `npm run check` passed 43 backend tests and 11 frontend tests; three
  symlink-dependent tests were skipped because Windows denied symlink creation.
- `npm run toolchain:setup -- --offline` and `npm run toolchain:smoke` passed.

### Known limitation

- Real mode executes trusted project Python with the current user's permissions;
  it is not an OS sandbox. Cross-platform packaging remains pending.
