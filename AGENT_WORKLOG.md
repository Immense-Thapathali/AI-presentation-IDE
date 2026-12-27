# Paper OS — Agent Worklog

## Status and scope

Paper OS `0.3.0-alpha.1` is a local-first STEM presentation IDE using LaTeX
and Manim source. This is the single consolidated agent worklog, replacing
the former progress board, Copilot/Gemini logs, backend milestone log, and
branch handoff. Historical files remain recoverable from Git.

The current cleanup is deliberately whole-file only. Active application code
was not refactored or trimmed merely because it might contain unused sections.
Package versions and documentation were updated to identify the alpha.

## Product evolution and consolidation

The original Present Studio prototype used a different deck format, React
editor, Vite project bridge, validator, and five-tool MCP server. It was
retired when the repository adopted the source-first frontend/backend
workspace architecture. Its isolated `legacy/` tree is now deleted.

The Paper OS baseline came from `gemini/f2-editor-milestone`. Fourteen branch
tips were inspected and preserved under `archive/*` tags. Compatible work was
merged or covered by the new baseline; incompatible prototype implementations
were not merged wholesale. Thirteen superseded remote branches were removed.
Later UI/toolchain agent branches were merged and deleted as well. `main` is
the sole maintained branch.

## Agent contributions

### Frontend foundation and integration

Gemini's baseline introduced the welcome and project open/create flows,
ordered slide/file explorers, source tabs, saving, slide CRUD/reordering,
mock/live API clients, design tokens, dialogs, presenter routes, and the
Maxwell demo. Integration added external-change refresh and dirty-buffer
conflict handling without overwriting concurrent edits.

### Backend, contracts, and CI

Copilot integrated atomic project storage and hash-guarded writes, manifest
validation, source/build separation, job concurrency and cancellation,
diagnostics, safe artifact paths and range requests, REST/SSE, and MCP tools.
High-quality video rendering is gated by verification of current scene source.
Contract checks cover schemas, REST shapes, and MCP tool drift.

Integration fixed Windows tool paths, line-ending-stable video hashes,
Playwright Chromium installation, awaited nested tests, and delivery-package
metadata. The backend package lock remains because it supports standalone
backend consumption; root CI primarily uses the workspace lock.

### UI refinement — Sonnet 5.6

Two agents refined separate areas: one covered design tokens, primitives,
workspace layout, welcome, command palette, settings, and export dialogs.
The other covered the slide navigator, file tree, source editor, PDF/video
stage, build console, and presenter/monitor views.

Opus 5.6 reviewed the combined result and identified fifteen issues. Follow-up
work fixed missing tokens, tab-style collisions, focus/border contrast,
clipped export controls, presenter overlays, lost select chevrons, narrow
thumbnails, inconsistent shared controls, and repeated status labels.
The build console can now be keyboard-resized, hidden, and reopened, with
height/visibility persisted. Playwright ports are configurable.

### Managed toolchain — GPT 6.3 Astra

The managed setup supports Windows x64, Linux x64/glibc, and macOS Intel/arm64.
It verifies pinned uv/TinyTeX release archives, provisions Python/Manim from
the locked Python project, discovers tool status, and runs real output smoke
tests. Unix native prerequisites and redistribution limits are documented in
`docs/TOOLCHAIN.md`.

Linux, Intel macOS, and Windows workflow jobs passed. Apple silicon jobs
received no runner; that platform is explicitly deferred, not reported passed.

### Real rendering and desktop packaging

Explicit real mode rebuilt the six-slide induction demo in the live browser.
Real LaTeX/TikZ PDF output and Manim video were observed in the workspace and
presenter. Smoke tests verified PDF text/page count, DVI, an 854x480 Manim
render, VP9 conversion, and full video decode.

TinyTeX's default mirror was unreachable locally. A SHA-256-verified official
daily archive supplied a local package repository while retaining the pinned
base. The large temporary installation was removed after validation.

The Linux Electron AppImage starts its bundled backend and static/API proxy
on loopback and copies demo projects into writable user data. Packaging tests
caught and fixed missing workspace runtime dependencies, a read-only fixture
path, shutdown hangs, and orphaned backend failure paths. Desktop build flags
are set by a Node script rather than a tracked environment file.

The packaging dependency layout also exposed incompatible Canvas resolution
in MCP PDF previews; the backend now resolves Canvas from PDF.js's own
dependency context. The existing preview test covers that regression.

## Whole-file cleanup for alpha

Deleted:

- The entire explicitly retired `legacy/` application, engine, configuration,
  and prototype project.
- `guide.md`, `next.md`, the completed old contract setup request, and stale
  Present Studio VS Code task/empty MCP configuration.
- `PROGRESS.md`, separate Copilot/Gemini logs, and the backend milestone log,
  consolidated into this document.
- Old PR9 screenshots and pre-refinement dark/light captures. The seven
  maintained browser-test screenshots remain.

Retained:

- Application runtime, tests, configuration, contracts, and toolchain locks.
- Demo build artifacts: fixtures and tests intentionally depend on them.
- `my-lecture/`: a standalone authored example, not a retired application.
- Current design/MCP/toolchain documentation and root MCP configuration.
- Git history, archive tags, and previously published assets.

## Verification evidence

After the alpha cleanup, full checks passed again: 66 backend tests with one
toolchain-dependent skip, 29 frontend unit tests, and 21 Chromium E2E tests.
Dependency audit reported zero vulnerabilities. Forty-two whole files were
deleted; no application runtime source was changed by this cleanup.

Before this cleanup, full checks passed with 66 backend tests and one
toolchain-dependent skip, 29 frontend unit tests, and 21 Chromium E2E tests.
Linux AppImage renderer/backend/demo smoke checks passed. Dependency audit
reported zero vulnerabilities after patched packager transitive overrides.

The post-packaging CI run `52048852607` passed. Managed toolchain run
`52048852678` passed Ubuntu, Intel macOS, and Windows; its Apple silicon job
was cancelled without a runner. The earlier published Linux preview artifact
is version 0.3.0; it predates this alpha cleanup and is not an alpha rebuild.

## Native Paper Slides documents

The implementation keeps the current `slideforge.json` project and its
per-slide LaTeX/Manim conventions as the working directory model;
the retired `deck.json` and `theme.json` contracts do not return. The ZIP
container adds document identity, a versioned manifest, and a SHA-256 file
inventory without duplicating the project tree.

Sonnet 5.6 implementation tracks started the work; the integration was
completed in the shared checkout after the background tracks were cancelled.
It adds a managed unpacked workspace, contract-typed open/save routes, and
CLI pack/unpack/inspect commands for directory-based MCP workflows. Package
open does not execute source; the existing real-build opt-in is unchanged.
Opus 5.6 review caught two races in document switching and save-state
tracking. The workbench now waits for pending loads, preserves dirty state
when writes overlap a save, and warns about unresolved literal assets
without blocking draft saves. Save As keeps atomic no-overwrite behavior;
filesystems without hard links require staging the package on another drive.

The full backend check passed 76 tests with the real toolchain required.
It rendered an opened induction deck with LaTeX, TikZ, Python-generated
figures, and Manim, and repackaged an MCP-edited Maxwell deck. Tests also
cover archive rejection, byte-for-byte source and asset preservation, and
process interruption immediately before atomic replacement. Frontend
verification passed the production build, 29 unit tests, 21 browser tests,
and two live acceptance tests including multi-buffer package saves.
The Linux x64 AppImage build advertised the POS MIME type and passed cold
and already-running file opens without automatically building; its backend
shut down with Electron. Actual file-manager registration depends on the
desktop integration. See `docs/POS_FORMAT_SPEC.md`.

## Alpha limitations

- Real mode executes trusted project Python/LaTeX with user permissions; it is
  not an OS sandbox. Default mode remains labelled mock output.
- The desktop package does not include the multi-gigabyte managed toolchain
  and forces mock mode. Source-checkout launchers support explicit real mode.
- Real backend export endpoints remain deferred; mock export UI screenshots
  are not evidence of a working real PDF handout exporter.
- The demo's LaTeX content can overflow a frame; successful compilation does
  not guarantee presentation-quality layout.
- Horizontal pane widths are not persisted; log data lacks per-line timestamps.
- Supplementary TeX packages are not individually pinned, and binary
  redistribution requires licensing/source-offer review.
- Apple silicon validation and Windows/macOS desktop installers are deferred.
