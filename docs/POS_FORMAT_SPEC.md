# Kernova Slides package format, version 1

## Scope

`.pos` is the native Kernova Slides document, intended for moving and saving an
editable presentation as one file. The package is a ZIP file with an explicit
document manifest, typed parts, a project-root relationship and an integrity
inventory. It follows OPC's package/part separation, not its XML dialect:
Kernova Slides defines the semantics, is not an OPC or `.pptx` implementation, and
does not require `[Content_Types].xml` or `_rels/.rels`.

The file extension is `.pos` (case-insensitive). The application MIME type
`application/vnd.paper-os.slides+zip` is not IANA-registered. A ZIP file without
a valid Kernova Slides manifest is not a Kernova Slides document.

## Parts and relationships

```text
lecture.pos
  manifest.json                             package metadata and integrity
  slideforge.json                           project title, author, order, settings
  template/preamble.tex                     editable theme and TeX packages
  slides/001-title/slide.json               slide metadata and source reference
  slides/001-title/slide.tex                text slide source
  slides/004-coil-demo/slide.json           animation metadata and scene class
  slides/004-coil-demo/scene.py             Manim source
  assets/illustrations/flux.png             optional project-local asset
```

The relationship from the package manifest to `slideforge.json` is mandatory.
That project's ordered slide IDs identify `slides/<id>/slide.json`. Each
slide's `source` or `scene` and optional `override` are relative to its slide
directory. Existing `figures/` inputs and source references retain their
directory-project semantics. Kernova Slides uses `template/preamble.tex`, slide
overrides, and manifest settings for presentation design; the retired
prototype's `deck.json` and `theme.json` are not new competing sources of
truth. An author-supplied design file can travel as an ordinary project part.

| Part | Type | Requirement |
| --- | --- | --- |
| `manifest.json` | `application/json` | Required package manifest |
| `slideforge.json` | `application/json` | Required v1 project metadata and ordered IDs |
| `slides/<id>/slide.json` | `application/json` | Required per ordered slide |
| `template/preamble.tex`, slide sources and overrides | UTF-8 editable text | Theme and all declared sources required |
| Other `.tex` or `.py` parts | UTF-8 editable text | Optional figure or support code |
| Other project files | Path-typed assets or opaque bytes | Optional; included where portable |
| Preview, build, cache, and installed-tool directories | Generated or machine-local | Not stored in v1 |

Editable author files and assets are stored once at their existing relative
paths. Build output (`build/`, `dist/`, and per-slide `build/`), `previews/`,
version-control metadata, dependency environments, common caches, `.env`
files, nested packages and temporary files are excluded. Generated preview
artifacts are rebuilt only on explicit request after opening. No executable
toolchain is embedded.

Portable projects must supply their local assets; unresolved literal TeX
`\includegraphics` and `\input` references rooted in `assets/` generate a
warning, including when checking common extensionless filenames. Warnings allow
saving and reopening drafts; a missing inventory member or project-declared
source is a hard error. Dynamic paths, arbitrary TeX search paths, Python
imports and external dependencies are not fully inferable from source; the
reader does not run source code or fetch them.

## Manifest

`manifest.json` is strict UTF-8 JSON. Unknown fields are rejected in v1.

| Field | Value |
| --- | --- |
| `format` | `"paper-os-slides"` |
| `version` | Integer `1` |
| `id` | Document UUID |
| `title` | Nonempty title, equal to `slideforge.json` |
| `createdAt`, `updatedAt` | ISO 8601 UTC timestamps; update must not precede creation |
| `relationships` | `{ "project": "slideforge.json" }` |
| `toolchain` | `{ "latex": "beamer", "python": "3", "manim": "community" }`, runtime families, not bundled tools |
| `files` | Array of `{ "path": "<relative path>", "size": <bytes>, "sha256": "<64 lowercase hex digits>" }` |
| `buildLock` | Optional; see [Build lock](#build-lock) |

The file inventory covers every non-manifest part exactly once. Hash the
original decompressed bytes, not parsed or re-encoded content. Inventory
order does not define slide order. The manifest is not itself in the
inventory. SHA-256 detects corruption and inconsistent parts; it does not
authenticate the author or make source safe. The underlying project format
remains version 1 and is validated separately.

### Slide engine

The deck engine is stored only in `slideforge.json` (`"engine": "beamer" |
"typst"`, absent = Beamer) and round-trips byte-for-byte with that part. The
package manifest stays at version 1; its `toolchain` field names runtime
families and is not the engine. Typst decks carry `template/deck.typ` and
`slide.typ` sources and are validated like any other text part. Readers that
predate engines reject Typst decks because `slideforge.json` contains an
unknown field.

### Build lock

Save also writes an optional `buildLock` to the package manifest:
`{ "engine": "beamer" | "typst", "latexCompiler"?, "toolchainVersion"?,
"typstVersion"?, "texPackagesPinned": false }`. It records what the author
used; it is informational and does not select or install tools.
`texPackagesPinned` is `false` because TeX packages are not individually
locked. Version 1 packages without it still open. Because v1 rejects unknown
fields, application versions that predate `buildLock` cannot open newer files.

## Opening, saving, and migration

Opening validates and extracts to a private managed workspace, then loads
that directory using the ordinary project services. Opening never executes
LaTeX or Python. Real rendering still requires explicit real mode and a
trusted document, and executes with the current user's privileges.

Save writes a new archive into a private sibling directory, flushes it,
reopens it for verification, and atomically publishes it. If preparation or
publication fails, the previous package remains intact. Save As requires a
new destination and creates a new document identity. Save to the attached
path retains its identity and checks the original package digest just before
replacement; this is not a cross-process locking protocol. The editor flushes
dirty source buffers before packaging. Package dirty state compares current
portable content with the last saved snapshot, independently of editor-buffer
dirty state. Extracted workspaces are discarded at server shutdown; save the
package before quitting to retain edits. A backend session keeps up to 16
opened workspaces alive so switching documents cannot invalidate outstanding
jobs; restart the app if that limit is reached.

Save As uses an atomic no-overwrite operation based on a hard link. For a
destination that does not support hard links (for example, FAT/exFAT), save
to a supported filesystem, then copy the finished `.pos` file.

The reader accepts version 1. Future versions must dispatch by format version,
retain an explicit version 1 reader or provide a documented non-destructive
migration, and never overwrite the original on a failed conversion. Existing
directory projects need no conversion: simply open one and use Save As.

The Electron File menu uses native path pickers. A Linux desktop integration
that registers the AppImage's MIME association can hand `.pos` paths to the
app. Without registration, use the File menu or pass the path as a command-line
argument. These are not claims of installer or association support on Windows
or macOS.

## Safety

ZIP entries are regular files (no explicit directory entries), stored or
deflated. Directories are implied by their files. Names are portable NFC
relative paths separated by `/`, with at most 32 components, 1,024 UTF-8
bytes total, and 255 bytes per component. Case/normalization collisions,
file/directory conflicts, links, special files, encrypted entries and
inconsistent local ZIP headers are rejected. Extraction uses exclusive file
creation in a private empty workspace, never a general unzip command.

Limits are 544 MiB for the ZIP, 4,096 entries including the manifest, 128 MiB
per entry, and 512 MiB total expanded bytes. Package and project metadata
are limited to 2 MiB per manifest, and editable source text to 16 MiB per
file. Decoded sizes must match the declared sizes. Project metadata, editable
text encoding, declared source references and hashes are verified before
activating the workspace. Syntax and build success are checked only during
explicit builds, not as a side effect of opening.

## Tooling and MCP

Run the backend build, then use its existing CLI:

```sh
node backend/.build/cli/main.js pos inspect lecture.pos
node backend/.build/cli/main.js pos unpack lecture.pos lecture-work
node backend/.build/cli/main.js mcp lecture-work
node backend/.build/cli/main.js pos pack lecture-work lecture-revised.pos
```

`inspect` verifies the package before printing metadata; `unpack` requires a
new directory. MCP opens a directory as before: read sources, edit, and add
assets through existing tools, then package the result without duplicating
those tools. The CLI never replaces an existing output package.
