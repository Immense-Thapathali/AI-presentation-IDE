# Kernova Slides — Agent Worklog

## Status and scope

Kernova Slides `0.3.0-alpha.2` is a local-first STEM presentation IDE using LaTeX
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

The original application baseline came from `gemini/f2-editor-milestone`. Fourteen branch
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

## Native `.pos` documents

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

## PDF export and the Typst slide engine

The request asked for Typst/Touying beside Beamer, gated on Beamer
single-slide build, deck build, preview and PDF export. `PROGRESS.md` had been
merged into this worklog, and real PDF export did not exist (`/api/export/*`
returned 501), so real export was built first, as the user chose.

- **Deck and export:** `core/deck-assembler.ts` concatenates per-slide PDFs
  (pdf-lib). **Build all** writes `build/deck.pdf`. The `export-pdf` job builds
  the selected slides (cache-aware), applies `full | core | skip-appendix`, and
  skips video slides or replaces them with a poster/title/caption page. It
  writes `build/export/handout.pdf` and `GET /api/export/latest.pdf` serves it.
  Export reuses a current video render at any quality, so it never downgrades
  a final render. Slide deletion cancels running exports.
- **Engines:** `slideforge.json` gains an optional `engine` (`beamer | typst`).
  It is absent on old decks, which are treated as Beamer, written on creation,
  and never changed. `backend/src/engines/` holds the engine definitions.
  `SlideBuilder` (build slide, build deck, diagnose; cancellation via the job
  signal) is created only in `BuildService.slideBuilder()`. Beamer behaviour
  and its wrapper are unchanged, and the Beamer input hashes still match the
  committed fixture outputs.
- **Typst:** the template is `template/deck.typ` (`deck-theme`), slides are
  `slide.typ`, and the wrapper is `#show: deck-theme` plus `#include` of the
  slide. A slide override exports its own `deck-theme`. Builds use `--root`
  set to the temp workspace, vendored packages only, and a proxy that blocks
  downloads; time limits and cancellation are shared with LaTeX. Short-format
  diagnostics map to project file, line and column, and package-internal
  errors map to the calling slide. Starter titles are markup-escaped.
- **Toolchain:** Typst 0.15.1 with per-platform SHA-256 pins. The packages are
  touying 0.8.1, fletcher 0.6.0, cetz 0.5.3, oxifmt 1.0.0 and uniwarn 0.1.1,
  locked per file at a fixed `typst/packages` commit. `toolchain:setup` installs
  them idempotently (`toolchain:typst` alone). Health re-hashes every vendored
  file.
- **Frontend (Sonnet 5.6 agent):** engine choice on deck creation, a read-only
  engine badge, a centralised `features/engines.ts`, an in-repo Typst
  CodeMirror stream mode, mock Typst decks, and Typst in health and
  diagnostics.
- **MCP:** `create_deck` (works on an empty root) and `export_pdf`;
  `project_health` reports `engine`. The contract is 1.1.0 and the MCP tool
  list now has 27 tools.
- **Other:** posters use a representative frame (`scale,thumbnail`) instead
  of the black first frame. The fallback for diagnostics without a location
  now uses the last error-like log line instead of the first progress line.
- **Review:** an Opus 5.6 review found four issues, all fixed with regression
  tests:
  - export downgraded high-quality renders;
  - exports were not cancelled when a slide was deleted;
  - unescaped Typst titles;
  - FFmpeg thumbnail memory.

Sample: `fixtures/typst-lecture` has Maxwell equations with `#pause`, a
fletcher diagram, a Matplotlib plot and a Manim slide. In real mode it builds
four slides, previews them, assembles a 7-page deck and exports 7 pages in
full or 5 pages for the core handout.

Verification (Linux x64, managed toolchain in a temp `SLIDEFORGE_TOOLCHAIN_HOME`):

- `SLIDEFORGE_REQUIRE_TOOLCHAIN=1 npm run check --workspace @kernova-slides/backend`
  passed 88/88 with no skips. This covers:
  - real Beamer: POS open, slide, figure and Manim builds, plus deck and export;
  - real Typst: lecture build, previews, deck, export, file:line errors, no
    reads outside the project, no unvendored package downloads;
  - health tamper detection;
  - mock and MCP flows, and the `.pos` engine round-trip.
- `PLAYWRIGHT_PORT=4573 npm run check --workspace @kernova-slides/frontend`
  passed: 34 unit tests and 21 Chromium E2E tests.
- Environment note: this sandbox reaches only GitHub, so the CTAN `tlmgr` step
  was skipped. The full TinyTeX bundle (SHA-verified), pgfplots 1.18.3 from
  GitHub, and the distro `dvisvgm`/`texlive-base` provided the same packages.
  The shipped setup script is unchanged in this respect.

## Hardening follow-ups

- REST rejects non-loopback `Host` headers and cross-origin state-changing
  requests (`403 FORBIDDEN_ORIGIN`). The desktop proxy now forwards the
  browser's `Host`. Binding `SLIDEFORGE_HOST` to a LAN address no longer serves
  remote clients.
- Slide duplication copies files byte-for-byte.
- MCP writes validate paths and metadata before checkpointing or writing.
- Real-build cancellation and timeouts kill the whole POSIX process group.
  Builds no longer receive terminal signals directly, so a hard-killed backend
  can leave them running.

## Alpha limitations

- Real mode executes trusted project Python/LaTeX with user permissions; it is
  not an OS sandbox. Default mode remains labelled mock output.
- The desktop package does not include the multi-gigabyte managed toolchain
  and forces mock mode. Source-checkout launchers support explicit real mode.
- PDF export concatenates per-slide PDFs; there are no cross-slide page
  numbers or PDF outlines. Touying features that lazily import unvendored
  packages (for example `mitex`, `meander`) fail offline.
- The demo's LaTeX content can overflow a frame; successful compilation does
  not guarantee presentation-quality layout.
- Horizontal pane widths are not persisted; log data lacks per-line timestamps.
- Supplementary TeX packages are not individually pinned, and binary
  redistribution requires licensing/source-offer review.
- Apple silicon validation and Windows/macOS desktop installers are deferred.

## LaTeX compiler selection

- Beamer decks store an optional `latexCompiler` (`pdflatex` default,
  `xelatex`, `lualatex`) through manifest, REST, MCP, build, `.pos` (`buildLock`)
  and contract 1.2.0. Only non-default compilers change text-slide input hashes.
- Added MCP `toolchain_doctor` and per-compiler toolchain status; setup records
  and installs XeLaTeX/LuaLaTeX support.
- Backend check passes; real managed-toolchain tests are skipped here. A scratch
  TinyTeX-1 compiled a `fontspec`/`unicode-math` document with XeLaTeX and
  LuaLaTeX under the builder's TeX restrictions. Real Beamer builds with these
  compilers and the updated setup script were not run.

## Editor asset import

- Contract 1.3.0 adds `POST /api/assets` with its own 8 MiB limit and checks
  PNG, JPEG and PDF signatures against their extensions. Portable names
  resolve under `assets/`; case-insensitive collisions return `409 ASSET_EXISTS`
  without replacing the original. SVG and path traversal are rejected.
- Drop, paste, and **Insert image** insert an image reference at the cursor.
  Beamer resolves `assets/...` from the compiler's workspace working
  directory, independently of the generated-figure `\graphicspath`. Typst
  resolves `/assets/...` through `--root`. Full decks reuse the same slide
  builder, which now copies asset inputs and includes them in cache
  invalidation. `.pos` already archives and restores those files.
- `PLAYWRIGHT_PORT=4621 npm run check` passed, including asset validation,
  concurrent uploads, workspace copying, `.pos` round trip, and editor tests.
  The full managed-toolchain suite skipped six tests. A separate text-build
  smoke check used real pdfLaTeX (TinyTeX) and pinned Typst 0.15.1 to compile
  PNG, JPEG and PDF imports in single-slide previews and full decks.

## Built-in AI panel

- Contract 1.4.0 adds `/api/ai/*`. `backend/src/ai/` holds the provider
  interface, an OpenAI provider (Chat Completions streaming over `fetch`, no new
  dependency) and a fake provider selected only by
  `SLIDEFORGE_AI_PROVIDER=fake`. The key is read from `OPENAI_API_KEY`; status
  reports only `configured`. Provider error bodies are never forwarded or
  logged because they can quote credentials.
- The panel shows the exact instructions and context, and needs agreement
  (kept in `sessionStorage` per provider). The backend refuses a request whose
  context differs from what was shown.
- Edits cover the selected text slide only; video scenes are not supported.
  Proposals are held in memory, single use, and checked against the source
  hash. Accept takes a checkpoint (`CheckpointService`, moved to `core/`) and
  writes with the same guard as `PUT /api/files`.
- Dirty buffers: Send, Accept and Undo are disabled while the slide or template
  has unsaved, saving or conflicting editor content. Text typed during an Accept
  is kept and shown as an external-change conflict.
- Undo is offered only for edits applied since the backend and page started,
  and is refused if the source changed afterwards. No build is started.
- `PLAYWRIGHT_PORT=4651 npm run check` passed with the fake and mock providers
  (six managed-toolchain tests skipped). No live OpenAI request was made, so the
  default model `gpt-5-mini` and real model output are unverified. AI edits were
  not compiled with a real LaTeX or Typst toolchain.

## Slide layouts and snippets

- Contract 1.5.0 adds optional text-slide `layout` input to REST and MCP.
  Omitting it preserves the engine's existing starter. Layouts seed source
  rather than persisting metadata; the mock, server, and snippet picker
  use the same templates. Mock builds remain the default.
- New text slides can start from seven layouts. **Insert snippet** inserts a
  body fragment at the cursor in the deck's engine. Figures use a box until
  replaced with a reference under `assets/`. The Beamer code layout uses
  built-in `verbatim` in a fragile frame, so it needs neither an added
  package nor shell escape. Typst layouts use built-in syntax and the
  existing Touying deck theme.
- The real layout test passed with all 14 slides producing one page each
  and no Beamer overfull warnings. Full `npm run toolchain:setup` stopped
  at missing native Cairo/Pango prerequisites. The separate text-only
  verification used the expanded TinyTeX release from the pinned date
  with upstream pgfplots and Typst 0.15.1 with its hash-locked packages.
- `PLAYWRIGHT_PORT=4701 npm run check` passed with the text compilers
  available: 108 backend tests, 48 frontend unit tests, and 27 browser
  tests. Six tests requiring the full managed toolchain skipped.

## Editor help

- CodeMirror provides find and replace in the active buffer and completion for
  the deck engine's commands and project asset paths. Typst inserts `/assets/`
  references, while Beamer inserts `assets/` references. The shortcuts help
  lists all three editor features, and a test checks the new bindings against
  the workspace and CodeMirror keymaps.
- Contract 1.6.0 adds `GET /api/files/search`. REST and MCP use the same
  guarded, bounded text scan. The default is 50 results, with a hard limit of
  100. The search dialog and mock client search saved contents and use the
  existing source navigation to open the result at its line and column.
- `PLAYWRIGHT_PORT=4731 npm run check` passed: 109 backend tests, 58 frontend
  unit tests, and 29 Chromium tests. Seven managed-toolchain tests skipped;
  keyboard interaction was not browser-tested on macOS.

## PDF click-to-source

- Contract 1.7.0 adds `GET /api/slides/{id}/source-location`. Beamer builds use
  `-synctex=1`; `backend/src/core/synctex.ts` is a small built-in reader, so no
  `synctex` binary is needed.
- SyncTeX only records the `\end{frame}` line for frame content, so
  `source-location.ts` searches the frame for the word under the click (read
  with pdf.js). Unmatched words open `\begin{frame}`.
- Typst is unsupported (no source map in 0.15.1). The mock client reports the
  lookup as unavailable rather than inventing a line. No MCP tool was added.
- `PLAYWRIGHT_PORT=4711 npm run check` passed (six managed-toolchain tests
  skipped). Real pdfLaTeX, XeLaTeX and LuaLaTeX mapping tests passed with
  Ubuntu TeX Live 2023; a one-off browser run against a real pdfLaTeX backend
  jumped to the clicked lines. TinyTeX, Windows and macOS are unverified.
