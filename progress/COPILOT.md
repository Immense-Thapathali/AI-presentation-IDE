# Copilot Work Log

**Owned area:** SlideForge backend, shared contract, CI and project progress.

## Current status
- [x] Repository audit and ownership split.
- [x] Expanded project validator to cover manifests, theme, symbols, slide files, element data, and assets.
- [x] Added validator regression tests.
- [x] Fixed SSE event framing in the Vite bridge.
- [x] Added GitHub Actions checks for tests, validation, and production build.
- [x] Complete P1 implementation and local backend verification.
- [ ] Inspect P1 Ubuntu/Windows CI and merge its PR before starting P2.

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

- Windows behavior depends on the new Windows CI run; this session is on Linux.
- Real builder and OS-specific symlink paths are outside P1.
- The new GitHub Actions matrix has not run until the P1 PR is opened; do not
  report Windows/CI as verified before inspecting completed workflow jobs.

### Known risks for local debugging

- Windows CI may skip symlink tests where the host denies symlink creation;
  those skips include a visible reason.
- Real LaTeX and Manim remain unimplemented, so auto mode intentionally stays
  on mock even when the tools are installed.
