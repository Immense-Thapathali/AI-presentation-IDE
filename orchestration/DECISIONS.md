# Decisions log

Append-only log of implementation decisions made without stopping to ask, per the
"no questions, decide and continue" working agreement. Newest entries at the bottom.

## 2024 — Frontend milestones F2/F3 (slide workspace: editor, preview, console)

- **Kept one frontend architecture; did not port old PR branches.** `fe/f1-build-pack`,
  `fe/f6-live-build`, and `fe/f7-polish` use a fundamentally different layout
  (`src/pages`/`src/store`, separate tsconfigs, 17k+ line diffs vs. `main`) that is
  incompatible with the current single-tree `frontend/src` foundation (F0/F1). Rather than
  merging two architectures, extended the existing `App.tsx` + Zustand (`state/studio.ts`)
  + `ApiClient` foundation in place. No code was copied wholesale from the old branches;
  their PRs were left open/untouched as instructed.
- **Hash is computed client-side.** The backend's `GET /api/files` response has no hash
  field (only `{path, content}`), even though `FileContent` in the OpenAPI contract allows
  an optional one. The frontend computes `sha256Hex(content)` via `crypto.subtle.digest`
  (see `src/api/hash.ts`) and sends it as `expectedHash` on `PUT /api/files`, matching the
  backend's own `sha256` hex digest of UTF-8 content. A mismatch (or writing when the file
  no longer exists) surfaces as `ConflictError` with `details.currentHash`, handled by a
  conflict dialog (Reload latest / Overwrite anyway).
- **Thumbnails**: video slides show the `poster.png` build artifact (with an icon
  fallback on 404/error); text slides show a simple document icon rather than rendering a
  PDF thumbnail per sidebar row, since rasterizing every slide's PDF just for a small
  sidebar icon would be wasteful. The full first page is rendered on-demand in the
  preview pane instead.
- **One global save/build shortcut handler.** Removed CodeMirror's internal `Mod-s`
  keymap in favor of a single `window` `keydown` listener in `App.tsx` for both
  Ctrl/Cmd+S (save active file) and Ctrl/Cmd+Enter (build active slide), to avoid
  double-save/double-build and keep shortcut handling in one place.
- **CodeMirror and pdfjs-dist are code-split.** `CodeEditor` is loaded via
  `React.lazy()` + `Suspense` (only pulled in once a file is opened) and `pdfjs-dist` is
  loaded via a dynamic `import()` inside `PreviewPane` (only once a text/PDF slide is
  previewed), keeping the initial bundle small per `FRONTEND_SPEC.md`'s guidance to
  lazy-load both.
- **LaTeX highlighting uses the CodeMirror 6 legacy STeX stream-mode**
  (`@codemirror/legacy-modes/mode/stex`) since there is no official first-class CM6 LaTeX
  language package; this is the standard community workaround.
- **Problem-jump is covered by an integration test, not e2e, because mock-mode never
  produces real diagnostics.** The mock LaTeX/Manim builders (`backend/src/builders/mock-builder.ts`)
  intentionally do not validate source content — by design, so there is no way to make a
  live mock build actually fail/produce a diagnostic through normal file edits. The
  "click a problem → opens file → jumps to line" behavior is instead verified in
  `src/App.test.tsx` by seeding `useWorkspaceStore` with a synthetic diagnostic and
  asserting the resulting file/line navigation. The Playwright e2e suite covers the
  parts that *are* exercisable against the live backend: open demo → edit a file → save
  (hash-checked write) → trigger a build → see the job appear in the Jobs console tab.
- **Inner editor/preview split and console height are fixed CSS, not resizable.** The
  spec's `SplitPane` requirement applies to the outer sidebar/workspace split (already
  wired); the inner source/preview 50/50 grid and the 160px console height are static for
  now, a scope simplification — revisit if users need to resize them.

## Frontend milestone F4 (presenter, presenter view, pre-flight)

- **Speaker notes are read from `slides/{id}/slide.json` via the existing file API,
  not a dedicated endpoint.** The `SlideSummary` the project list returns has no
  `notes` field in `contract/openapi.yaml` (only `patchSlide`'s request body accepts
  `notes`, and its response is still a plain `SlideSummary`). Rather than requesting a
  backend contract change, `src/presenter/notes.ts` reads and JSON-parses the slide's
  own metadata file, matching how the editor already opens per-slide source files.
- **`PresenterChannel` wraps `BroadcastChannel` with a `localStorage`-event fallback.**
  Modern browsers/Node all ship `BroadcastChannel`, but the spec calls for a graceful
  fallback (mirroring the Fullscreen API requirement), so `src/presenter/channel.ts`
  detects `BroadcastChannel` at construction time and otherwise writes JSON to
  `localStorage` under a channel-scoped key; the native `storage` event only fires in
  *other* windows, which is the same same-window exclusion `BroadcastChannel` itself has.
- **Present shortcut is F5 (and Ctrl/Cmd+Shift+Enter), not Ctrl/Cmd+Enter.**
  Ctrl/Cmd+Enter is already bound to "Build slide" from F2/F3. Overloading it for
  Present would make the two conflict depending on focus, so Present got its own
  binding (F5, the universal "start presenting" key in PowerPoint/Keynote/Google
  Slides) plus a chorded alternative, while Ctrl/Cmd+Enter keeps building.
- **Overlay "steps" are PDF pages rendered with pdfjs, not separate PNG-per-page
  artifacts.** The mock/real LaTeX builder only ever writes a single `slide.pdf`
  (see `backend/src/builders/mock-builder.ts`); there is no per-page PNG artifact to
  request. `BuiltOutputStage` renders the requested page of the cached `pdfjs`
  document instead, reusing the same approach `PreviewPane` already uses in the
  editor, and shares one `PDFDocumentProxy` cache across the main and preload calls.
- **The presenter-view window mirrors the pointer as a single dot, not full pen
  strokes.** Streaming a vector path (or the whole canvas) over `BroadcastChannel`
  for every mouse move was out of scope for this milestone; the audience window
  only needs to see where the presenter is pointing, so only normalized point
  coordinates are broadcast and redrawn as a laser-style dot regardless of whether
  the presenter is in pen or laser mode. Pen strokes remain fully drawn on the
  presenter's own screen.
- **Countdown timer defaults to 20 minutes with no numeric entry UI.** `T` toggles
  between elapsed/countdown; countdown always restarts at a fixed 20-minute default
  (`COUNTDOWN_DEFAULT_SECONDS` in `src/state/presenter.ts`). A custom duration input
  was left out as a scope simplification — revisit if lecturers need other lengths.
## Backend Milestone 5 (real builder mode) — integration-m5

- **New host dependency: `texlive-latex-extra`.** The chosen TikZ figure-build
  strategy wraps each `slides/<id>/figures/*.tex` body in
  `\documentclass[tikz]{standalone}` so every figure compiles to a tightly
  cropped single-page PDF independent of the parent slide's preamble. This
  requires `standalone.cls` (and `preview.sty`), which ship in
  `texlive-latex-extra` — not part of the base `texlive-{base,latex-base,
  latex-recommended,pictures,science,fonts-recommended}` set already present
  on this machine. Installed via
  `apt-get install -y --no-install-recommends texlive-latex-extra`. Any other
  environment (CI, other dev boxes) running the real-mode figure builder or
  `test/real-builder.test.mjs` needs the same package; the backend's health
  check only verifies `pdflatex`/`latexmk` are present, so a box with
  `pdflatex` but not `texlive-latex-extra` will not skip the real-compile
  integration test — it will instead fail with a real, file/line diagnostic
  ("Missing file: standalone.cls"), which is graceful-but-not-skipped.
  Flagging as a follow-up: either document this as a required tool for `real`
  mode in `backend/docs/MCP.md`/deployment notes, or switch the figure
  builder to a dependency-light `article`-class crop fallback.
- **Builder mode selection stays project-wide, not literally per slide type,
  for M5.** `selectBuilderMode('auto', toolchain)` now picks `real` globally
  once `pdflatex` is found (the only real builder implemented this
  milestone is the Beamer text-slide builder). When the resolved mode is
  `real` and a video slide is built, `BuildService` throws a clear
  `BUILDER_NOT_IMPLEMENTED` `ProjectError` rather than silently falling back
  to mock — manim support is explicitly deferred to M6. A true per-slide-type
  mode would need a larger `BuildService`/metadata refactor; left out of
  scope for this milestone and noted here for M6 planning.
- **Two pre-existing tests in `backend/test/server.test.mjs` were rewritten,
  not skipped or weakened**, because they encoded the pre-M5 "auto mode
  always mocks, even with every tool present" stub behavior, which M5's brief
  explicitly supersedes: `'auto builder mode stays mock even when every tool
  is detected'` → `'auto builder mode selects real once pdflatex is
  detected'` (now asserts `builderMode: 'real'`), and the base health test's
  expected `reason` string was updated to match the new wording. All other
  original 43 tests are unchanged and still pass.
- **Shared default Beamer theme** lives in `backend/src/core/beamer-theme.ts`
  (`DEFAULT_BEAMER_PREAMBLE`) and is now used by `project-service.ts` for new
  projects; `fixtures/demo-lecture/template/preamble.tex` already matched
  this content exactly, so the fixture itself needed no edit.
- **Lint is always run and reported separately from compile status**: both
  the pure-TS structural lint (brace/environment balance, missing
  `\includegraphics`/`\input` targets) and, when available, `chktex`
  (LaTeX) and `ruff` (figure `.py` scripts) emit `Diagnostic`s tagged
  `source: 'lint'`, distinct from `source: 'latex'`/`'python'` compile
  diagnostics, so a clean compile with lint warnings is never reported as an
  unconditionally clean build.
- **`pdftoppm`/ghostscript not installed in this environment** — PNG slide
  thumbnail generation is skipped gracefully (`RealBuilder.writeThumbnails`
  no-ops when `toolchain.pdftoppmPath` is null); this path is therefore only
  exercised by code review, not by an automated test, in this environment.
