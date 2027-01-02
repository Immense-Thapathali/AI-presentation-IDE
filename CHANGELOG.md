# Changelog

## Unreleased

- Kernova Slides is now released under the MIT License.
- New workspace layout: the slide fills the window, the ribbon has large captioned
  buttons in named groups, and the slide list shows only numbers and pictures.
- Click the slide, or Edit text, to edit its text. The text panel starts closed.
- Present is the only slide show button outside the Slide Show tab.
- Theme and every other preference are in one Settings dialog, also reachable
  from the home page. Command search moved to the Help tab (Ctrl+K still works).

## 0.4.0-alpha.1

- Exported and full-deck PDFs have bookmarks: one per slide, grouped by section.
- Fix mock builds failing on slide titles with Greek, Devanagari, arrows or other
  characters outside the standard PDF fonts.
- PDF export includes slide text that is still being typed.
- Edit slide text without touching source: headings, paragraphs, bullets and
  captions have fields beside the slide, with bold, italic, underline, size,
  colour and alignment, for Beamer and Typst. Formulas, code and unrecognised
  markup are left alone. Edits can be undone.
- Renaming a slide also renames its matching heading.
- Export every selected slide to PDF, and duplicate or move a whole selection
  from the ribbon.
- Simpler screens: the home page needs only a title to start, slide thumbnails
  are larger, the assistant takes the inspector's place instead of squeezing the
  slide, and build details stay out of the way until source is shown.
- Add optional deck-wide slide numbers (position, start number, unnumbered title
  slide), shown in the preview, slide show and exported PDF. They can also be
  switched on and off from the command palette.
- Add PDF export options: all, selected or custom slide ranges, video frames on
  or off, slide numbers on or off, and A4 or Letter pages.
- Keep the build console closed during successful builds, show "Build done", and
  open it on failure.
- Estimate build time and count slides and videos before building a received
  `.pos` deck, with a warning for unusually large work.
- Build received decks one slide at a time with progress, and render projects
  created on this computer concurrently.
- Layouts are picked from a visual gallery, with new Blank, Title, Image and
  text and Full image layouts. The ribbon is one compact row, build tools join
  Home only while source is shown, and the slide list and properties can be
  hidden.
- All shortcuts now come from one registry with a searchable, customisable
  reference. Adds slide multi-selection, copy/cut/paste, slide undo/redo,
  change layout, go to slide by title and text formatting keys. Ctrl/⌘+P now
  opens the slide switcher in the workspace.
- A new user starts in a simple editor with a slide inspector; the source editor
  and build console are hidden until asked for.
- **Changed slide show keys** to match PowerPoint: Space now goes on instead of
  playing the video (use K), N is next (notes moved to S), P is previous (pen
  moved to Ctrl/⌘+P). Add arrows up/down, Enter, Backspace, slide number +
  Enter, white screen, laser toggle, erase (E), mute and video speed keys.
- "Next" starts a waiting video before moving on, the video player has a speed
  selector, and the presenter view can drive the show with next/previous keys.
- Fix the Linux CI Electron smoke test: skip its WebGL check where WebGL is
  unavailable, report the slide's own error on failure, and run it without GPU
  acceleration.
- Replace the two mismatched logos with one Kernova mark, regenerate every icon,
  favicon, social and splash image from it (`npm run brand:generate`), and give
  the Windows desktop app a full-size icon.
- Keep slide show keys working after clicking an interactive slide, and make
  Space play or pause a video slide instead of moving on.
- Fix interactive slides going blank in the slide show when the canvas was
  resized, or failing when the show started on them.
- Start the slide show from the beginning (F5) or from the current slide
  (Shift+F5).
- Rework the editor to feel like PowerPoint: tabbed ribbon, File view, slide-first
  canvas, speaker notes pane, slide context menu and a status bar with zoom.
- Fix lost speaker notes on reload or close, and keep a source file's line
  endings instead of rewriting it when reopened.
- Speaker-note edits no longer make a built slide stale.
- Fix undo history being lost on view changes, stale or blank thumbnails after a
  build, and presentations starting before all slides were checked.
- Fix the clipped first and fifth slides in the induction demo.
- Show what each build job is doing: compiler, real or mock, current slide,
  duration and timestamped log lines, in the console and the status bar.
- Keep LaTeX warnings when a rebuild is served from the cache.
- Point Beamer "Undefined control sequence" errors at the line that uses the
  command instead of `\end{frame}`, and select that slide when jumping to it.
- Fix a false save conflict after saving project metadata.
- Fix concurrent slide changes within one server failing or losing slides.
- Fix MCP accepting manifests that REST rejects, refusing to restore a deleted
  `slide.tex`, and rejecting video assets.
- Fix protected paths being writable with different letter case, corrupt build
  metadata breaking project loading, and deleting an unknown slide cancelling a
  running build.
- Add a WebGL slide to the Electron smoke test.
- Hide `.git` and `.slideforge` from the project file tree, keep the checkpoint
  list working when one record is damaged, and allow undoing added videos over
  16 MB.
- Allow Manim up to 60 seconds to start before reporting the toolchain broken.
- Reworked the workspace around a labelled ribbon with Slides, Insert, Build,
  View, Panels and Present groups. Duplicate and Delete slide moved there from
  the slide rail.
- Refreshed the light and dark themes, slide rail, output stage, console,
  dialogs and Welcome screen.
- Remember slide, editor and preview pane widths across reloads.
- Fix slides that kept showing "Building" after a running build was cancelled.
- Add `docs/LIMITATIONS.md` as the single list of known limitations, and an
  `AGENTS.md` guide for coding agents.
- Run the Electron smoke test in CI on Linux with Electron's sandbox enabled,
  covering interactive slide isolation, network blocking, and freeze recovery.
  Fix a race in the test that lost its key press before the presenter was ready.
- Add an engine-independent interactive slide foundation with editable JavaScript,
  a validated PNG fallback, bounded typed parameters, Beamer/Typst contract and
  API support, and `.pos` preservation. Interactive slides use the fallback for
  PDF export and when isolated rendering is unavailable.
- Run interactive JavaScript in a script-only opaque iframe and dedicated worker
  with a network-blocking CSP and validated `postMessage` parameters. Surface
  JavaScript failures in diagnostics and allow resetting a stuck slide without
  blocking the app renderer.
- Generate bounded number, boolean, and select controls for interactive
  parameters, and synchronize presentation-session values between the presenter
  and audience canvases without changing saved defaults.
- Add a read-only MCP deck preflight and retain the existing PDF export tool.
  Add sandboxed Chromium interactive previews with validated parameter
  overrides, bounded JavaScript errors, and fallback PNGs on runtime failure.
  PDF export continues to use the static fallback image.
- Add an interactive 2D wave to the demo presentation with amplitude,
  frequency, and phase controls, plus a poster fallback for PDF exports.
- Add local Three.js WebGL rendering for interactive slides, with mouse/touch
  orbit and zoom, synchronized camera state, reset controls, off-screen
  animation pause, GPU cleanup, and a 3D wave demo with a PDF fallback poster.
- Add predictable presentation playback: persisted deck-wide autoplay, per-video
  overrides and volume, pause-on-navigation, replay controls, and a visible
  manual Play fallback when browser autoplay policy blocks a clip. Saved audio
  is never muted to force playback.
- Add persistent deck sections to the slide navigator. Create, rename, collapse,
  reorder, and delete empty sections; move any slide type between them without
  duplicating or creating another presentation. Section membership is preserved
  in `.pos` files and exposed through REST and MCP.
- Import MP4/WebM assets by dropping them on the slide navigator or editor.
  Kernova Slides validates container signatures and MIME types, generates a PNG
  poster, creates an ordinary video slide, preserves media in `.pos` files, and
  uses the existing presenter player and PDF poster-placeholder export.
- Rebrand the user-facing product as Kernova Slides, add the supplied geometric
  logo and application icons, and update web, desktop, export and documentation
  labels and npm workspace names. Preserve legacy project, MIME, MCP,
  environment, storage, and desktop app identifiers for compatibility.
- Fix `.pos` conflict detection on Windows: `realpath` canonicalizes valid paths,
  so package replacement now relies on regular-file and descriptor identity
  checks instead.
- Click a real Beamer preview to open the matching source line (SyncTeX, all
  three LaTeX compilers). Mock, stale and Typst previews explain why it is
  unavailable. Slides built earlier need one forced rebuild. Contract 1.7.0.

- Find and replace in the current file, complete Beamer or Typst commands and
  project asset paths, and search saved project files with keyboard navigation
  to the matching line and column. The bounded REST search shares its
  implementation with MCP `search_files`. Contract 1.6.0.
- Start Beamer and Typst slides from one of seven optional layouts, or use
  **Insert snippet** to add engine-specific source at the editor cursor.
  REST and MCP slide creation still default to the existing blank starter.
  Contract 1.5.0.
- Built-in **AI assistant** panel (OpenAI, optional): propose an edit to the
  selected Beamer or Typst slide, review the diff, then accept or undo. Shows
  what is sent and requires opt-in, rejects stale proposals, takes a checkpoint
  before writing, and adds **Fix this error** to build problems. Contract 1.4.0.
- Import PNG, JPEG and PDF assets by dropping, pasting, or using **Insert image**
  in the editor command palette. Inserts a Beamer or Typst image reference at
  the cursor; assets work in slide and deck builds and travel with `.pos` files.
- Real deck build (`build/deck.pdf`) and PDF export with depth filters and
  video placeholder pages; `POST /api/export/pdf` no longer returns 501.
- Typst (Touying) as a second slide engine beside Beamer, chosen per deck at
  creation, behind one builder interface, with pinned Typst 0.15.1 and
  hash-locked touying/fletcher/cetz packages, Typst diagnostics with file/line,
  editor highlighting, MCP `create_deck` and `export_pdf`, and the sample
  `fixtures/typst-lecture`.
- Video poster frames now use a representative frame instead of frame 0.

## 0.3.0-alpha.2

- Fix stale video playback after rapid presentation navigation and add
  unavailable-media recovery.
- Fix local Linux AppImage packaging with explicit publisher detection disabled.
- Record current cross-platform validation evidence and remaining release
  blockers.

## 0.3.0-alpha.1

- Marked Kernova Slides as experimental alpha software across application packages.
- Removed the retired Present Studio app, obsolete branch guides, duplicate
  progress logs, stale editor configuration, and superseded screenshots.
- Consolidated agent contributions, validation evidence, and limitations in
  `AGENT_WORKLOG.md`.
- Retained the active source-first UI, local backend/MCP, real-build toolchain,
  maintained demo fixtures, and Linux desktop packaging.

The earlier prototype history is preserved in Git and `archive/*` tags.
