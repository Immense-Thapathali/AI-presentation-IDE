# Kernova Slides API and project contract

The compatibility identifiers, manifest filename, and schema references remain
`slideforge`/`slideforge.json` as documented below.

This directory is the source of truth for the REST/SSE API and on-disk project
formats. Backend and frontend implementations must follow these schemas; when
they change, update this contract first and add an entry to `CHANGELOG.md`.

## Files

- `openapi.yaml` — OpenAPI 3.1 description for REST, SSE, and generated artifacts.
- `schemas/slideforge.schema.json` — version 1 project manifest schema.
- `schemas/slide.schema.json` — shared text/video slide metadata schema.
- `examples/` — representative request payloads, errors, project data, and job state.

## Project and path safety

Project files are the source of truth. The manifest's `slides` array defines
display order, while each slide directory contains `slide.json` and source files.
All API file paths are relative to the currently opened project. The backend
must reject traversal, absolute paths, and symlinks that resolve outside the
project root. Generated files live under each slide's `build/` directory and
must not replace authoring sources.

The optional version-1 `sections` array groups slide IDs without replacing the
manifest's authoritative `slides` order. Existing manifests without `sections`
are entirely unsectioned. A manifest with sections lists unsectioned slides
first, followed by each section's slides in section order. Section and slide
membership are validated atomically; deleting a non-empty section is rejected.

Video playback settings are project data: optional
`settings.videoAutoplay` controls the presentation default, and optional video
metadata `autoplay` (`true`, `false`, or `null` for inherit) plus `volume`
(`0..1`) controls individual clips. Playback never depends on PDF export.

Text slides compile a Beamer wrapper around `template/preamble.tex`, optional
`override.tex`, and the `slide.tex` frame body.

Optional `settings.slideNumbers` (`enabled`, `position`, `start`, `skipTitle`)
turns on deck-wide numbering; it is off when absent. Numbers follow the
manifest's slide order, one per slide: all pages of a multi-page slide share it,
and ranges and filtered exports keep the numbers of the full presentation.
`skipTitle` leaves the first slide unnumbered and gives the next one `start`.
Numbers are drawn over the slide by the preview, slide show and PDF exporter,
not written into slide sources.

`POST /api/export/pdf` accepts `videoSlides` (`placeholder` draws a static frame,
`text` keeps title and caption only, `skip` omits the slide), `slideIds` to limit
the slides, `slideNumbers: false` to leave numbers out, and `paper` (`slide`,
`a4`, `letter`) with `orientation`. Overlays can produce multiple
PDF pages. Figures are separate source files in `figures/` and their generated
images are written under `build/figures/`. Video slides have a Manim scene and
produce low/high quality media plus a poster. Video is not embedded in exported
PDFs except as an optional placeholder page.

Interactive slides are engine-independent members of the same ordered deck.
Their `slide.js`, `fallback.png`, and validated parameter declarations live
under `slides/<id>/`; the project package includes these files like other
authoring sources. During presentation, the source runs in a sandboxed iframe
and a dedicated worker with an offscreen canvas; the opaque iframe origin cannot
read the parent app, and its content security policy blocks network access.
Runtime failures appear as `interactive` diagnostics and can be reset. The
fallback is used when isolated rendering is unavailable and for PDF export.
Presenter parameter changes are scoped to the current presentation session and
do not modify the saved declaration defaults. Optional `renderer` metadata
defaults to `canvas`; `webgl` selects the locally bundled Three.js runtime.
WebGL slides support orbit and zoom input, synchronize camera state during a
presentation, and use their fallback if WebGL cannot initialize. The runtime
pauses animation-frame callbacks while the canvas is off screen and terminates
the worker when leaving the slide.
Existing manifests and slide metadata remain valid without interactive slides.

## API conventions

- The backend listens on port `4317` by default; clients must permit a
  configurable API base URL for local wrapper use.
- Successful build/render/export creation returns HTTP `202` with a job.
- File writes are UTF-8 and atomic.
- `GET /api/files/search` searches saved project text with the same path guards
  and scan limits as MCP `search_files`. Results include a one-based line and
  UTF-16 column for each match.
- Binary asset import uses `POST /api/assets` with
  `application/octet-stream`, a `filename` query parameter and, for video,
  `X-Asset-Mime-Type`. Images and PDFs are limited to 8 MiB; MP4/WebM videos
  are limited to 64 MiB. Extension, declared MIME and file signature are
  checked; sanitized names are created atomically under `assets/` and
  collisions are rejected.
- Interactive slide metadata declares bounded `number`, `boolean`, and `select`
  parameters with defaults. Optional `renderer` is `canvas` or `webgl` and
  defaults to `canvas`; WebGL uses the app-bundled Three.js runtime and does not
  grant slide code network access. Parameter names are portable JavaScript
  identifiers; numeric bounds and select options are validated when metadata is
  read or written. Interactive slides do not change the selected deck engine.
- Imported videos are version-1 video slides with optional `media` and
  `poster` project-relative asset paths. Existing video slides without those
  fields remain Manim slides. `GET /api/slides/{id}/media` serves an imported
  video with byte-range support; `GET /api/slides/{id}/poster` serves its
  imported PNG poster.
- The UTF-8 `/api/files` route rejects binary image, PDF and video asset paths
  with `BINARY_FILE`.
- Errors use `{ "error": { "code": "...", "message": "...", "details": {} } }`.
- `GET /api/slides/{id}/source-location` maps a click on a real Beamer preview
  (PDF points from the top-left) to a project file and line using SyncTeX.
  Mapped paths are project-relative; anything outside is never returned.
- `/api/ai/*` edits one text slide through a backend-held provider. Proposals
  are never written before accept, accept is guarded by the source hash and
  checkpointed, and no response or log contains an API key.
- `POST /api/slides` and MCP `create_slide` accept an optional text slide
  layout that seeds editable source for the deck's engine. The layout is not
  stored in project metadata; omitting it keeps the blank starter.
- Job and file-change updates are published as named events over
  `GET /api/events`.
- Mock builder output must be clearly disclosed by health/toolchain information
  and visible mock watermarks; mock output is never represented as a real render.

SSE event names use JSON payloads in the `data` field:

| Event                        | Payload schema                |
| ---------------------------- | ----------------------------- |
| `job.created`, `job.updated` | `JobEventData`                |
| `job.log`                    | `JobLogEventData`             |
| `slide.status`               | `SlideStatusEventData`        |
| `diagnostics.updated`        | `DiagnosticsUpdatedEventData` |
| `file.changed`               | `FileChangedEventData`        |
| `project.reloaded`           | `ProjectReloadedEventData`    |

## MCP tools

The backend exposes the same project core over MCP stdio. Tool implementations
must use the same path guards, validation, job queue, and diagnostics as REST;
they must not provide arbitrary filesystem access.

- `list_slides`
- `get_slide`
- `duplicate_slide`
- `update_slide`
- `list_files`
- `read_file`
- `write_file`
- `edit_file` (unique exact-text replacement guarded by required SHA-256)
- `add_asset` (bounded image/diagram/video import with MIME, extension and
  content validation)
- `search_files` (bounded literal search of project text)
- `list_checkpoints`
- `restore_checkpoint` (explicit confirmation; writes a safety checkpoint first)
- `create_section`, `update_section`, `delete_section`, `reorder_sections`
- `update_project_settings`
- `create_slide`
- `reorder_slides`
- `delete_slide`
- `build_slide`
- `build_all`
- `render_video` (quality: `low` or `high`)
- `preflight_deck` (read-only project trust, toolchain, and slide readiness)
- `create_deck`
- `export_pdf` (interactive slides use their static fallback PNG)
- `render_preview` (built real output only; PDF pages, up to three video frames,
  or a sandboxed interactive slide at validated parameter values)
- `mark_video_verified`
- `get_diagnostics`
- `get_job`
- `list_jobs`
- `cancel_job`
- `project_health`

`render_preview` returns MCP image content and structured output metadata. It
rejects mock, stale, missing, failed, oversized, or unrenderable outputs rather
than substituting placeholders. Text/PDF input is capped at 32 MB, video at
64 MB, each FFmpeg operation at 15 seconds, and each PDF stage at 10 seconds.
Interactive preview requires an installed Playwright Chromium runtime. Install
it with `npx playwright-core install chromium`. It runs in
an opaque `sandbox="allow-scripts"` iframe under a no-network CSP; a dedicated
worker keeps synchronous slide code from blocking the MCP process. Preview
execution is time- and image-size-bounded, and failures return the slide's
fallback PNG with bounded JavaScript error text. WebGL previews use the
locally bundled Three.js modules and also fall back if WebGL initialization
fails.
`get_diagnostics` returns
severity, project-relative source location and a short source excerpt when
available; mock mode reports that LaTeX/Manim validation is unavailable.
Authoring edits and slide deletion save bounded snapshots under the internal
project checkpoint directory. MCP paths remain project-relative and exclude
generated, VCS, dependency and checkpoint storage.

## Initial implementation boundary

This is the B0 contract milestone. It specifies behavior but does not claim that
the REST server, builders, job queue, artifact serving, or MCP tools are
implemented. Those arrive in later backend milestones and must be tested before
being described as functional.
