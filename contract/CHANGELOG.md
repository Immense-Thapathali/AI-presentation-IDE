# Contract changelog

## 1.20.0 — PDF export options and slide numbers

- The manifest gains optional `settings.slideNumbers` (`enabled`, `position`,
  `start`, `skipTitle`), also accepted by `PATCH /api/project/settings`.
  Existing projects are unchanged.
- `POST /api/export/pdf` accepts `videoSlides: text` and optional `slideIds`,
  `slideNumbers`, `paper` and `orientation`.

## 1.19.0 — build estimates and deck scheduling

- Add `GET /api/builds/estimate` (`BuildEstimate`): static, side-effect free
  for unapproved projects, and never executes project code.
- `Job` gains optional `slidesDone`, `slidesTotal` and `remainingSeconds` for
  deck-wide builds.
- A deck-wide build compiles several slides at once for projects created on this
  computer, and one at a time in slide order otherwise. While several compile,
  `currentSlideId` is the most recently started one.

## 1.18.0 — more slide layouts

- `SlideLayout` gains `blank`, `title`, `image-text` and `full-image`.

## 1.17.0 — undo slide deletion

- `POST /api/slides/{id}/restore` restores a slide deleted since the project was
  opened. Ids of restorable slides are not reused.

## 1.16.0 — visible build jobs

- `Job` gains optional `compiler`, `builderMode` and `currentSlideId`.
- `JobLogEventData` (and MCP `get_job` log entries) gain an optional
  `timestamp`.
- Document the `Diagnostic.snippet` field the backend already sends.

## 1.15.1 — file save and asset clarifications

- File writes store the submitted bytes; `FileWriteResult.expectedHash` is the
  hash of the stored file.
- Protected project areas are matched case-insensitively at any depth, and
  metadata filenames must use their exact case.
- MCP `write_file`/`edit_file` validate metadata like REST saves.
- MCP `add_asset` accepts MP4 and WebM, as already documented.
- Unreadable build metadata is treated as never built.
- Speaker notes no longer count towards a build's `inputHash`, so editing them
  does not make a slide stale. Older build metadata is upgraded in place.
- `GET /api/files/tree` leaves out `.git` and `.slideforge`.
- A damaged checkpoint is left out of `list_checkpoints` instead of failing it.
- `restore_checkpoint` can undo an added video over 16 MB, and redo it.

## 1.15.0 — local WebGL interactive slides

- Add optional interactive slide `renderer` metadata (`canvas` by default,
  `webgl` for the locally bundled Three.js runtime).
- Specify camera synchronization, off-screen animation pause, WebGL fallback,
  and worker cleanup behavior without changing the slide type or deck engines.

## 1.14.0 — sandboxed interactive MCP preview

- Extend MCP `render_preview` with validated parameter overrides for
  interactive slides.
- Interactive preview uses a local Playwright Chromium runtime, a script-only
  opaque iframe, network-blocking CSP, bounded execution, and the project's
  fallback PNG when runtime errors occur.

## 1.13.0 — MCP deck preflight

- Add read-only `preflight_deck` to report project trust, toolchain readiness,
  slide output status, and presentation/export limitations.
- List the existing `create_deck` and `export_pdf` tools in the MCP contract.
- Document that interactive JavaScript preview is unavailable in MCP until an
  approved isolated browser runtime is provided; PDF export continues to use
  the slide's fallback PNG.

## 1.12.0 — interactive runtime diagnostics

- Add `interactive` to diagnostic sources for JavaScript errors reported by
  sandboxed interactive slides. Existing diagnostic sources are unchanged.

## 1.11.0 — interactive slide project format

- Add engine-independent `interactive` slides with `slide.js`, `fallback.png`,
  and up to 64 declared number, boolean, or select parameters.
- Number parameters require finite minimum/maximum bounds and an in-range
  default; select defaults must be one of their bounded, unique options.
- Existing project manifests, Beamer/Typst engine selection, and `.pos` file
  inventory semantics remain unchanged.

## 1.10.0 — presentation video playback

- `slideforge.json` settings accepts optional `videoAutoplay` (default `false`
  in projects that omit it).
- Video slide metadata accepts optional `autoplay` (`boolean` or `null` to
  inherit) and `volume` (`0..1`). Legacy Manim and imported video slides keep
  inheriting autoplay with full volume.
- Added `PATCH /api/project/settings` and MCP `update_project_settings` for
  persistent presentation playback preferences.
- `PATCH /api/slides/{id}` accepts `autoplay` and `volume` for video slides.
  Browser playback policy is reported by the UI and never bypassed with silent
  muting.

## 1.9.0 — deck sections

- Version-1 `slideforge.json` accepts an optional ordered `sections` array.
  Existing manifests omit it and remain wholly unsectioned. Each section has a
  stable id, title, collapsed state and ordered slide id list.
- Added section create, patch, delete and reorder REST/MCP operations. Deleting
  a non-empty section fails with `SECTION_NOT_EMPTY`; slides are never deleted
  with their section.
- `PUT /api/slides/order` optionally accepts section memberships so a slide can
  move between sections in the same atomic operation. Omitting memberships is
  backward compatible and preserves current section membership.
- `POST /api/slides` and MCP `create_slide` accept `sectionId` to create
  directly in an existing section, including when that section is empty.

## 1.8.0 — imported video assets

- Extend `POST /api/assets` to bounded MP4/WebM imports. Video requires a
  matching MIME header, extension and container signature; assets remain
  sanitized, atomic, and collision-safe.
- `POST /api/slides` accepts `mediaPath` and `posterPath` for an imported video
  slide. New `slide.json` metadata stores optional `media` and `poster` paths;
  existing Manim video metadata remains unchanged.
- Added byte-range `GET /api/slides/{id}/media` and
  `GET /api/slides/{id}/poster`.
- Imported videos are presented as native video with controls and exported as
  poster-based PDF placeholders. No PDF embedded-video playback is promised.

## 1.7.0 — PDF click-to-source

- `GET /api/slides/{id}/source-location?page&x&y` maps a point on a current
  real Beamer build (PDF points from top-left) to a project file and line, or
  `{ found: false }`. Mock, Typst, stale and missing builds answer 409.
- Real Beamer builds also write `slides/<id>/build/slide.synctex.gz`, with
  project-relative input paths, and record `synctexHash` in build metadata.

## 1.6.0 — project text search

- `GET /api/files/search` exposes the same bounded literal project search as MCP
  `search_files`. It returns excerpts and one-based source locations, defaults to
  case-insensitive matching, and excludes binary, generated and internal files.

## 1.5.0 — slide layouts

- `POST /api/slides` and MCP `create_slide` accept an optional `layout` on text
  slides: `title-content`, `two-column`, `figure`, `equation`, `theorem`, `code`,
  or `section`. The chosen layout seeds editable source in the deck's engine
  without changing metadata. Omission preserves the blank slide; supplying a
  layout on a video slide fails with `INVALID_SLIDE`.

## 1.4.0 — built-in AI panel

- `GET /api/ai/status` reports only `configured`.
- `POST /api/ai/context` returns, verbatim, what a request would send.
- `POST /api/ai/proposals` streams (SSE) a proposed edit of one text slide and
  requires `consent: true` and a matching `contextHash`. Closing the connection
  cancels. Nothing is written.
- `DELETE /api/ai/proposals/{id}` discards; `POST …/{id}/accept` checkpoints and
  applies with the files API source-hash guard;
  `POST /api/ai/checkpoints/{id}/restore` undoes. No build is started.
- API keys come only from the backend environment and are never returned.

## 1.3.0 — asset import

- `POST /api/assets?filename=…` imports up to 8 MiB of raw PNG, JPEG or PDF
  bytes. The extension must match the signature. Unsafe paths are rejected;
  portable names are stored under `assets/`. Existing names return
  `409 ASSET_EXISTS` without replacing the original.
- The UTF-8 `/api/files` route rejects PNG, JPEG and PDF asset paths with
  `BINARY_FILE`.

## 1.2.0 — selectable LaTeX compiler

- `slideforge.json` accepts an optional `latexCompiler` (`pdflatex` | `xelatex` |
  `lualatex`) on Beamer decks. Absent means `pdflatex`; new Beamer decks write it.
- `POST /api/project/create` accepts an optional `latexCompiler`; combining it
  with `engine: typst` fails with `INVALID_PROJECT`.
- `Health.tools.latexCompilers` (optional) reports each compiler.
- MCP adds `toolchain_doctor`; `create_deck` accepts `latexCompiler` and
  `project_health` reports it.
- `.pos` package manifests may carry an optional `buildLock`.

## 1.1.0 — slide engines and PDF export

- `slideforge.json` accepts an optional `engine` (`beamer` | `typst`). Absent
  means `beamer`; it is written explicitly on creation and never changes.
- `POST /api/project/create` accepts an optional `engine` (default `beamer`).
- `Health.tools.typst` reports the pinned Typst compiler and vendored packages.
- Diagnostics may report `source: typst`.
- `POST /api/export/pdf` and `GET /api/export/latest.pdf` are implemented
  (previously `501`). Errors: `EXPORT_EMPTY` (422), `EXPORT_NOT_FOUND` (404).
- MCP adds `create_deck` and `export_pdf`.

## 1.0.8 — native Kernova Slides documents

- `POST /api/project/open` accepts `.pos` files as well as project directories.
- `GET /api/project/package` reports the active document attachment and dirty state.
- `POST /api/project/package` saves the attached document or creates a new package.
- Project-directory schema and MCP operations are unchanged.

## 1.0.7 — MCP authoring and checkpoints

- Added conflict-guarded exact-text edits, bounded image/diagram imports,
  bounded text search, and safe checkpoint listing/restoration.
- Defined snapshots before file edits, slide metadata changes, reordering and
  slide deletion.

## 1.0.6

- Added `render_preview` for built real PDF pages and bounded video frames.
- Added source-located build diagnostics with snippets and overfull-box warnings;
  mock validation limits are explicit.

## 1.0.5

- Health tool statuses now report `ready`, `missing`, or `broken` plus a
  diagnostic message.
- Health detects SlideForge's managed Windows Python/Manim/TinyTeX paths and
  the npm-bundled FFmpeg executable rather than relying on system `PATH`.

## 1.0.4 — source-bound video verification

- Add optional `verifiedSourceHash` to video slide metadata.
- Record scene source hashes for low-quality video renders and preserve the
  low-render hash when writing high-quality build metadata.
- Include an optional error code on failed jobs and a reason for active builder
  mode in health responses.

## 1.0.3 — video verification and MCP completion

- Added the video verification state transition and low-render verification
  requirement.
- Added optional `expectedHash` to file writes for conflict-safe edits.
- Documented 400/409 verification and high-quality render responses.
- Defined the initial SlideForge MCP interface contract.

## 1.0.2 — build artifact metadata

- Define the JSON response schema for `build/meta.json`, including its input
  hash, builder mode, timestamp, page count, and optional video quality.

## 1.0.1 — B1 identifier range

- Permit slide numeric prefixes of three or more digits, so projects can exceed
  999 slides without generating identifiers that violate the schema.
- Cap slide IDs at 128 characters to keep generated project paths portable.
- Keep phase-1 video metadata null and constrain source filenames and scene class
  names to portable, non-injectable identifiers.

## 1.0.0 — B0 initial contract

- Defined the version 1 project manifest and text/video slide metadata.
- Defined REST operations for project lifecycle, files, slides, builds, videos,
  jobs, diagnostics, exports, events, and build artifacts.
- Standardized structured errors, job/diagnostic shapes, status values, and
  project-root-relative path restrictions.
- Documented that mock output must be labelled and source files remain separate
  from generated outputs.
