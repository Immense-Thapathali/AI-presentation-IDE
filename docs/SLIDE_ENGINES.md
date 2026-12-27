# Slide engines: Beamer and Typst

Kernova Slides decks are built by one of two slide engines:

| Engine | Deck template | Slide source | Per-slide override | Diagnostics source |
| --- | --- | --- | --- | --- |
| `beamer` (LaTeX) | `template/preamble.tex` | `slide.tex` | `override.tex` (`\input` after the preamble) | `latex` |
| `typst` (Typst + Touying) | `template/deck.typ` | `slide.typ` | `override.typ` exporting its own `deck-theme` | `typst` |

## Choosing an engine

The engine is chosen once, when the deck is created (Welcome → **New deck**,
`POST /api/project/create { engine }`, or MCP `create_deck`). It is stored in
`slideforge.json` as `"engine": "beamer" | "typst"`. Decks created before
engines existed have no `engine` field and are Beamer decks. There is no UI or
API to change the engine, engines are never mixed inside a deck, and nothing is
converted automatically.

## LaTeX compiler (Beamer only)

A Beamer deck may set `"latexCompiler": "pdflatex" | "xelatex" | "lualatex"` in
`slideforge.json`; absent means `pdflatex`. Choose it at creation
(`POST /api/project/create { latexCompiler }` or MCP `create_deck`); new Beamer
decks record `pdflatex` by default. Typst decks reject the field. Builds use the
selected compiler with the same flags and fail with `TOOLCHAIN_NOT_READY`,
naming it, when it is unavailable. TikZ figures always use pdfLaTeX. XeLaTeX or
LuaLaTeX are needed for templates that use `fontspec`/`unicode-math`.

## One builder interface

`backend/src/engines/` owns every engine-specific fact: template files, starter
slide, wrapper generation, compiler invocation, mock page estimate, and the
diagnostics source. `BuildService.slideBuilder()` is the only place that picks
an engine; the rest of the backend, REST API, MCP and frontend use the
`SlideBuilder` interface (`engines/types.ts`):

- `buildSlide(slide, quality, inputHash, context)` → metadata, output files
- `buildDeck(entries, title)` → one PDF assembled from per-slide outputs
- `diagnose(log, slide)` → file/line/column diagnostics
- cancellation: the job's `AbortSignal` (`context.signal`) terminates the
  compiler process tree; every compiler run has a 120 s limit

## Single-slide builds match the deck

A single-slide build wraps that slide in the deck template:

- Beamer: `slides/<id>/build/_wrapper.tex` = `\documentclass[aspectratio=169]{beamer}`,
  `\input{template/preamble.tex}`, optional override, the slide source.
- Typst: `slides/<id>/build/_wrapper.typ` = `#import "/template/deck.typ": deck-theme`,
  optional `#import "/slides/<id>/override.typ": deck-theme as slide-theme`,
  `#show: deck-theme`, `#include "/slides/<id>/slide.typ"`.

The full deck (`build/deck.pdf`, written by **Build all**) and the PDF export
(`build/export/handout.pdf`) are the page-for-page concatenation of those
per-slide PDFs, so a slide previewed alone is identical to its deck pages.
The Typst template therefore omits a page counter.

## Figures and animations

Figures and Manim animations are engine-independent:

- `slides/<id>/figures/*.py` (Matplotlib, `FIG_OUT`) → PNG; `figures/*.tex`
  (TikZ standalone) → PDF; images are copied. Outputs land in
  `slides/<id>/build/figures/`.
  - Beamer: `\includegraphics{plot}` (graphicspath is set).
  - Typst: `#image("build/figures/plot.png")` (relative to the slide file).
- Video slides render `scene.py` with Manim. In the deck/export they become a
  placeholder page with the poster frame, title and caption, or are skipped.

## Typst toolchain and packages

`npm run toolchain:setup` installs, and `npm run toolchain:typst` repairs, the
pinned Typst compiler and vendored packages in `<toolchain>/typst`:

- Typst **0.15.1** release archive per platform, SHA-256 pinned in
  `toolchain/versions.json`.
- Packages from `typst/packages` at a pinned commit, every file SHA-256 locked
  in `toolchain/typst-packages.lock.json`: **touying 0.8.1**, **fletcher 0.6.0**,
  **cetz 0.5.3**, plus their runtime dependencies **oxifmt 1.0.0** and
  **uniwarn 0.1.1**. `npm run toolchain:typst-lock` regenerates the lock
  (maintainers only).
- Health (`GET /api/health` → `tools.typst`, MCP `project_health`) runs
  `typst --version` and re-hashes every vendored file; any mismatch reports
  `broken`.

Touying features that lazily import other packages (for example `mitex`
blocks or `meander` article layouts) are not vendored and fail offline.

## Click-to-source (Beamer only)

Clicking a real Beamer preview opens the source near the clicked text
(`GET /api/slides/{id}/source-location`).

- Every compiler runs with `-synctex=1`. The result is saved as
  `build/slide.synctex.gz` with temporary workspace paths made
  project-relative; its hash is stored with the build, so a map is never used
  for another PDF. Paths outside the project are ignored.
- Beamer reads a whole frame before typesetting it, so SyncTeX reports the
  `\end{frame}` line (fragile frames: a temporary `.vrb` file). The word under
  the click is then searched for in that frame. Text in files `\input` from a
  frame keeps its own lines.
- When no word matches (images, most math, macro-generated text) the editor
  opens at `\begin{frame}`. Comments are skipped; repeated words are matched by
  order of appearance on the page, which can be off by a line or more.
- Mock builds, stale or failed previews and video slides show an explanation
  instead. The mock API always reports the lookup as unavailable.
- Typst decks are unsupported: Typst 0.15.1 exposes no source file or line for
  PDF output.

## Build safety

Typst builds follow the same rules as LaTeX builds: they run only in explicit
real mode, in a temporary workspace holding only `template/` and the slide's
directory. Typst runs with `--root <workspace>` so it cannot read files outside
that copy, `--ignore-system-fonts` (embedded fonts plus `template/fonts/`),
`--package-path` pointing at the vendored packages, an empty package cache, and
proxy variables pointing at a closed local port, so unvendored package imports
fail instead of downloading.

## MCP

- `create_deck { title, engine, author?, latexCompiler? }` scaffolds a deck in an empty MCP root.
- `toolchain_doctor` reports tool readiness for the deck and suggests fixes.
- `create_slide`, `read_file`, `write_file`, `edit_file` edit sources.
- `build_slide`, `build_all`, `render_preview` build and view output.
- `get_diagnostics` returns `source: "typst"` errors with file/line/column.
- `export_pdf { depthFilter?, videoSlides?, waitSeconds? }` writes the handout.

## Sample

`fixtures/typst-lecture` has equations with `#pause` reveals, a fletcher
diagram, a Matplotlib plot and a Manim animation slide.
