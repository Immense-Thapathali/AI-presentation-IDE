# Kernova Slides Frontend Specification

## Product and ownership

Kernova Slides is a local-first text/LaTeX slide output workspace for STEM lecturers.
Its familiar presentation-editor layout centers on slide navigation and a large
built-output stage. The stage is read-only: show generated output without
browser PDF-reader chrome; do not add direct object editing or a canvas
designer. Source remains available through an explicit action, and presenter
mode shows built outputs only.

## Stack

React 18, strict TypeScript, Vite, Tailwind CSS, Zustand, CodeMirror 6, pdfjs,
lucide-react, resizable panels, Vitest with Testing Library, and Playwright.
Self-host Inter and JetBrains Mono using `@fontsource`.

## API access

`src/api` owns an `ApiClient` interface with `HttpApiClient` and in-memory
`MockApiClient` implementations. Select mock/live through `VITE_API_MODE`.
Generate contract types from `contract/openapi.yaml` with
`openapi-typescript`. Keep mock data and placeholder PDF, MP4 and poster assets
inside `/frontend`, each smaller than 200 KB.

## Design system

Use CSS variables for color, 4 px-grid spacing, radius, shadow and motion.
Default to dark theme, provide light theme, and follow the system setting on
first launch. Use one accent color, crisp borders, generous whitespace, strong
contrast, 120–180 ms motion and `prefers-reduced-motion`.

Build keyboard-accessible primitives under `src/ui`: Button, IconButton, Tabs,
Tooltip, Dialog, Menu, Toast, Badge, Kbd, Spinner, Skeleton, EmptyState and
SplitPane. Provide visible focus rings, ARIA roles and WCAG AA contrast. A
`/kitchen-sink` route demonstrates every primitive in both themes.

## Screens

### Welcome and workspace

Welcome supports recent projects, opening by path, opening the demo and creating
a project. The workspace top bar shows project/build status, Build slide
(Ctrl/Cmd+Enter), Build all, Split/Code only/Preview only presets,
Export and Present. The theme is in Settings.
Build slide saves pending source edits, builds only the selected slide, and
refreshes its PDF or video artifact when the job completes.

The left sidebar has Slides and Files tabs. Slides show type, build status and
first-page/poster thumbnails, with New text/video, Duplicate, confirmed Delete,
Move up/down and drag reorder actions. Files displays the project tree.

The workspace shows the active slide's built output as a clean slide view, with
no embedded PDF-reader controls, and a Go to source code action. Source editing
opens in a VS Code-style dialog only on request. It opens
the slide's `slide.tex` or `scene.py` source, supports switching to `slide.json`,
and provides line numbers, dirty state and Ctrl/Cmd+S. Files opens any selected
project file in the same editor.

Text slides display the latest generated PDF as slide output without reader
chrome; video slides play the latest generated MP4 with its poster. Built
artifacts use ETag revalidation, and the
presenter prefetches adjacent slide outputs so navigation can reuse cached
responses. Show a stale banner when source changed after build.

The bottom console has Build log filters, Problems with jump-to-file/line,
Jobs with progress/cancel, and Toolchain with installed/missing tools and a
visible mock-mode notice. Resize it vertically with a keyboard-accessible
splitter, and hide or reopen it from the workspace toolbar.

### Presenter

`/present` fills the app viewport, shows the built PDF or video output, slide
title and page counter, and provides previous/next controls. Each PDF page
(including Beamer overlays) is presented in order before advancing to the next
slide. Support Right, Down, Space, Enter, PageDown and N (next); Left, Up,
PageUp, Backspace and P (previous); Home/End; a slide number then Enter; G
(jump list); B or period (black screen); W or comma (white screen); Esc or minus
(exit); F (toggle browser fullscreen); S (notes); T (timer); Ctrl/Cmd+P (pen);
Ctrl/Cmd+L or held L (laser); E (erase ink); K (play/pause video); M (mute); and
`<`/`>` (video speed). On a video slide that has not started on this visit,
"next" starts the video instead of moving on; autoplaying and failed videos do
not hold it back, and key auto-repeat never starts one. Focused buttons, form
fields and the native video keep their own keys. These keys keep working after
clicking an interactive slide. Prefetch the adjacent built slide outputs.

`/presenter-view` opens in a second window and synchronizes using
`BroadcastChannel`: current/next slide, notes, timer and slide counter. It
forwards the next and previous keys to the show. A pre-flight dialog lists
stale, failed and never-built slides, with Full, Core only and Skip appendix
filters.

### Other dialogs and quality

Export supports depth filtering and skip/placeholder video slides. Settings
Ctrl/Cmd+Shift+P or Ctrl/Cmd+K opens a command palette, Ctrl/Cmd+P switches
slides by title, and `?` or Ctrl/Cmd+/ opens the searchable shortcut reference,
where shortcuts can be changed. Every shortcut is declared in
`frontend/src/features/keyboard/commands.ts`.

A new user starts in a simple editor: slide list and a preview
that fills the window, with the build console hidden and source editing behind
Edit source. Clicking the slide, or Edit text, opens the slide inspector.
Saved view and console choices are kept. The slide list and the inspector can be
hidden (View tab), and that choice is kept too. The ribbon has large
captioned buttons and two-row stacks; build and snippet tools join Home only while source is shown. Text layouts are
chosen from a gallery of previews.

The inspector edits plain slide text (`features/source/slideText.ts`). It works
on source ranges, reparses after every edit and refuses one that would change
anything else. Anything it does not recognise stays source-only.

Provide skeletons, empty states, retryable error boundaries, toasts and a clear
backend-unreachable banner. Store only UI preferences in localStorage (layout,
theme and recent projects), never project content. Support widths down to
1100 px. Lazy-load pdfjs and CodeMirror language modes.

## Milestones

- F0: scaffold, tokens, primitives, kitchen sink, checks, Playwright and mock mode.
- F1: app shell, resizable layout, welcome, mock API and project loading.
- F2: slide list, file tree, editor tabs, saving and slide actions.
- F3: PDF/video preview, builds/jobs, console and Problems jump-to-source.
- F4: presenter, presenter view and pre-flight.
- F5: export, settings, command palette, shortcut help, pen and laser pointer.
- F6: generated live API types, real backend integration in mock-builder mode,
  and contract mismatch fixes through request files.
- F7: accessibility, performance, code splitting, errors/empty states and
  screenshots (current captures live under `build-logs/screenshots/`).

Each milestone requires passing checks, Playwright screenshots of new screens
and an updated progress entry.
