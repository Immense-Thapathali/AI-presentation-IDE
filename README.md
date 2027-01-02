# Kernova Slides — Alpha

**Version: 0.4.0-alpha.1.** Experimental software for trusted local projects,
not a production-ready or sandboxed document editor. macOS arm64 and Intel
validation remain incomplete. See [known limitations](./docs/LIMITATIONS.md) for
what does not work or is unverified. The implementation history, agent
contributions, and cleanup decisions are recorded in
[AGENT_WORKLOG.md](./AGENT_WORKLOG.md).

See the [release-readiness assessment](./docs/RELEASE_READINESS.md) for current
platform evidence, confirmed fixes, and release blockers.

Kernova Slides is a local-first, source-based slide workspace for STEM lectures.
Each deck uses one slide engine, Beamer (LaTeX) or Typst (Touying), chosen
when the deck is created. It includes a React/Vite app, a local Node backend, a starter project,
and an MCP server for presentation-aware coding agents.

The generated brand kit is in `frontend/public/logo`, `icons`, `favicon`,
`social`, and `splash`. Refresh the application and desktop icons with
`npm run brand:generate`; it renders them with the installed Playwright
Chromium.

## Slide engines

Pick **Beamer** or **Typst** when you create a deck; the choice is stored in
`slideforge.json` and cannot change later. Existing decks are Beamer decks.
Both engines share one build pipeline: single-slide previews are wrapped in the
deck template, **Build all** writes `build/deck.pdf`, and **Export PDF** writes a
depth-filtered handout with animation placeholder pages. Matplotlib figures and
Manim animations work with both. See [docs/SLIDE_ENGINES.md](./docs/SLIDE_ENGINES.md)
and the sample `fixtures/typst-lecture`.

Beamer decks can also choose a LaTeX compiler (`pdflatex` by default,
`xelatex` or `lualatex`) at creation.

### Slide layouts and snippets

When creating a text slide, pick a layout from the previews: **Blank**,
**Title**, **Title and content**, **Two columns**, **Section divider**, **Image
and text**, **Full image**, **Equation**, **Code**, **Figure with caption** or
**Theorem**. Layouts seed editable Beamer or Typst source. Image layouts start
with a box that compiles without an image; replace it with a reference to an
imported file in `assets/`.

To add part of a layout to an existing source file, open the command palette (Ctrl+K)
and choose **Insert snippet**. Choose a snippet to insert at the cursor in the
deck's language. In Beamer, place body snippets inside a frame.

### Import images and video

With a `.tex` or `.typ` source open, drop or paste an image into the editor, or
choose **Insert image** in the command palette. PNG, JPEG and PDF files up to
8 MiB are copied into `assets/`, and an engine-specific image reference is
inserted at the cursor. SVG is not supported. If the sanitized filename is
already taken, rename the file and try again; the existing asset is unchanged.

Drop an MP4 or WebM video on the slide navigator to create a video slide after
the drop target. Dropping it in the editor creates a video slide after the
selected slide. Videos are limited to 64 MiB; the backend checks the filename,
MIME type and container signature. Kernova Slides generates a PNG poster,
shows it in the navigator, and uses the normal presenter video player. Imported
videos and posters are included when you save a `.pos` document. PDF export uses
the poster as a placeholder; it does not promise embedded video playback.

### Organise slides into sections

Use **Section** in the slide navigator to create an organisational group inside
the current presentation. Sections can be renamed, collapsed, reordered and
removed when empty. Drag text, imported video and Manim slides into a section,
reorder them there, or drag them back to the unsectioned area. A section never
creates a second deck and never deletes its slides. Before deleting a non-empty
section, move its slides somewhere else. Section membership and ordering travel
with `.pos` documents in both Beamer and Typst projects.

### Video playback during presentation

In **Presentation preflight**, choose whether videos autoplay; it is off by
default. Kernova Slides persists that project preference and also supports an
optional per-video override and volume setting in the workspace preview. With
autoplay off, "next" first shows the video slide, then starts the video, then
moves on. A playing, paused or finished video does not hold "next" back, and
returning to the slide resets it. Navigation pauses the previous clip, and only
the active video can play. The player has a playback speed selector. Browser
autoplay policy is not bypassed: if playback is blocked, the presenter remains
on a clear manual **Play** control ("next" also starts it) and the saved audio is
not silently muted.

### Slide show keys

| Action                         | Keys                               |
| ------------------------------ | ---------------------------------- |
| Next                           | → ↓ Page Down, Space, Enter, N     |
| Previous                       | ← ↑ Page Up, Backspace, P          |
| First / last                   | Home / End                         |
| Go to slide                    | number then Enter, or G for a list |
| Black / white screen           | B or . / W or ,                    |
| End the show                   | Esc or -                           |
| Pen / laser / erase ink        | Ctrl+P / Ctrl+L or hold L / E      |
| Play or pause video / mute     | K / M                              |
| Video slower / faster          | < / >                              |
| Fullscreen / notes / timer     | F / S / T                          |
| Start from beginning / current | F5 / Shift+F5 (in the workspace)   |

On macOS, ⌘P and ⌘L also work. The presenter view window accepts the next and
previous keys.

### Editing shortcuts

Press **?** or **Ctrl+/** (**⌘/**) for the full, searchable list and to change
shortcuts. Shortcuts do not fire while you type, except commands such as Save.

| Action                                  | Windows / Linux          | macOS            |
| --------------------------------------- | ------------------------ | ---------------- |
| Command palette / go to slide           | Ctrl+Shift+P / Ctrl+P    | ⌘⇧P / ⌘P         |
| New / duplicate / delete slide          | Ctrl+M / Ctrl+D / Delete | ⌃M / ⌘D / Delete |
| Select all, extend (in the slide list)  | Ctrl+A, Shift+↑↓         | ⌘A, ⇧↑↓          |
| Move slide                              | Ctrl+↑↓ or Alt+↑↓        | ⌘↑↓ or ⌥↑↓       |
| Copy / cut / paste slides               | Ctrl+C / X / V           | ⌘C / X / V       |
| Undo / redo slide changes               | Ctrl+Z / Ctrl+Shift+Z    | ⌘Z / ⌘⇧Z         |
| Bold, italic, underline (source editor) | Ctrl+B / I / U           | ⌘B / I / U       |
| Export PDF / Build all                  | Ctrl+Shift+E / B         | ⌘⇧E / B          |

Slide undo lasts while the project stays open. A deleted slide can be restored
until the backend restarts. Section creation and deletion are not undoable.

### Editor help

- In the source editor, press **Ctrl+F** (**⌘F** on macOS) to find and replace
  text in the current file, including unsaved edits.
- Beamer and Typst command suggestions appear as you type. Press **Ctrl+Space**
  (**Option+I** also works on macOS) to show completions manually. Image paths
  come from the project's `assets/` directory and use `/assets/` in Typst.
- Press **Ctrl+Shift+F** (**⌘⇧F** on macOS), or choose **Search project** in the
  command palette, to find literal text across saved files. Press **Enter** to
  search, then **↓** to focus the first result and **Enter** to jump to it.
  Binary and generated files are excluded. Results are capped.

## Native presentations (`.pos`)

Open a `.pos` path from Welcome, or use **File → Open .pos** in Electron.
To package an ordinary project directory, open it and choose **Save .pos**
in the workspace.
Edit the unpacked working project as usual, then **Save** to write the
original package. **Save As** creates a separate document at a new path.
The file carries source, project-local assets, ordering, and design settings;
build tools and caches are not included. Opening a document does not render
its source. Use explicit real mode only for projects you trust. Missing
literal asset references are reported as warnings so you can save drafts.

See [the format spec](./docs/POS_FORMAT_SPEC.md) for package semantics and CLI
commands for validating, unpacking, and repackaging agent-edited projects.

### Build estimates and scheduling

When you open a `.pos` deck that has slides to build, a dialog shows its slide
and video counts and an **estimated** build time for this computer. The estimate
uses cores, memory and earlier lower-quality render times, counts up-to-date
slides as zero, and says when confidence is low. It only reads source files, so
nothing runs, and it does not replace [project approval](#trusting-a-project-for-real-builds).
Unusually large work asks for confirmation. The slide show preflight shows the
same summary.

**Build all** shows progress and can be cancelled. The console stays closed
unless the build fails; open it from the ribbon at any time.

How a project is scheduled:

- **Created on this computer** (New project, or MCP `create_deck` in a new
  folder): slides render concurrently, limited by cores and memory.
- **Everything else** (every `.pos`, copied or downloaded folders, and projects
  created before this feature): one slide at a time, in slide order.

The backend records created folders in `local-projects.json` in its per-user
configuration directory. Nothing inside a project or package can change this.

## Run locally

Requires Node.js 20.19 or newer.

```powershell
npm ci
npm run dev
```

Open http://127.0.0.1:5173. By default, the build service uses clearly labelled
mock output. To execute source files in projects you trust with the managed
toolchain, opt in before starting the app:

```powershell
$env:SLIDEFORGE_BUILDER = 'real'
npm run dev
```

Real mode runs LaTeX and Python/Manim project sources on your computer. Do not
enable it for projects from untrusted sources; OS-level sandboxing is not
provided.

In the live workspace, **Build all** runs the project build job, reports its
progress, and refreshes slide statuses when it completes.

### Refresh UI screenshots

With dependencies installed, run `npx playwright install chromium` once, then
`npm run screenshots`. The command starts a disposable local app, captures the
homepage, new project form, editor, toolbar, AI panel, build console, dialogs,
presentation and presenter view, and shuts the app down afterward. Ports 5173
and 4317 must be free. It uses labelled mock builds and an offline fake AI
provider; no API key or real toolchain is needed.

The screenshot gallery and actual run report are saved in
[`build-logs/`](./build-logs/README.md). Failures exit nonzero and retain a trace
and failure screenshot in `frontend/test-results/screenshots/`.

The [Refresh screenshots](./.github/workflows/screenshots.yml) workflow does
this automatically after every merge to `main` and commits the updated
`build-logs/`. You can also start it from the Actions tab.

### AI assistant

The **AI assistant** panel proposes edits to the selected text slide (Beamer or
Typst). It is optional and uses OpenAI. Set these variables for the backend
before starting it:

| Variable                  | Purpose                                                         |
| ------------------------- | --------------------------------------------------------------- |
| `OPENAI_API_KEY`          | Required for the assistant. Read by the backend only.           |
| `SLIDEFORGE_OPENAI_MODEL` | Optional model name (default `gpt-5-mini`).                     |
| `SLIDEFORGE_AI_PROVIDER`  | `fake` selects an offline test provider. Leave unset otherwise. |

```bash
OPENAI_API_KEY=... npm run dev
```

`npm run dev` uses the live backend. The frontend's mock API mode instead uses a
built-in mock assistant and sends nothing. Before the first request
the panel shows the slide source, deck template and diagnostics that will be
sent, and asks for your agreement. Nothing is written until you accept the diff;
a checkpoint is taken first, and **Undo AI edit** restores it while the backend
keeps running. Save unsaved changes before sending or accepting. The assistant
never starts a build.

The live Welcome page offers two disposable demos: the electromagnetic
induction starter and a 10-slide Maxwell's equations deck with real LaTeX
outputs and a rendered Manim wave animation. The Maxwell project sources and
sample outputs are in [`fixtures/maxwell-equations`](./fixtures/maxwell-equations);
the development launchers seed editable copies outside the repository.

## Desktop app

The Electron desktop app starts a bundled frontend and local backend on
loopback, copies the demo project into the app's per-user data directory, and
does not need a separate terminal or development server.

Build the Linux x64 AppImage:

```bash
npm ci
npm run desktop:build
```

The artifact is written to
`dist/desktop/Kernova Slides-0.4.0-alpha.1-x86_64.AppImage`.
The AppImage currently uses clearly labelled mock builds by design. It does
not bundle the large Python/Manim/TeX toolchain because redistribution still
requires licensing and source-offer review. Install that toolchain separately
with `npm run toolchain:setup` before using real builds in a source checkout.

## Desktop development

The Electron wrapper launches an isolated live frontend/backend pair without
affecting the browser development server:

```powershell
npm run desktop:dev
```

Desktop development requires Node.js 22.12 or newer; browser development keeps
the Node.js 20.19 minimum above.
It opens Kernova Slides in a context-isolated, sandboxed Electron window and keeps
editable copies of the induction and Maxwell demos under
`%USERPROFILE%\.paper-os\desktop-dev\`.
The desktop backend defaults to mock builds; set
`$env:SLIDEFORGE_BUILDER = 'real'` before launching to opt into real builds.
Run `npm run desktop:smoke` for a one-shot renderer/security check.

The packaged smoke path can be run without publishing with
`npm run desktop:pack:dir`. The Linux package starts independently of the
development server and has been verified with its own renderer/backend smoke
test. See
[the managed toolchain guide](./docs/TOOLCHAIN.md#scope-and-release-cautions)
before planning distribution.

## Managed build toolchain

On Windows x64, Linux x64 (glibc), or macOS (Apple silicon or Intel), install
the [native prerequisites](./docs/TOOLCHAIN.md#native-prerequisites) first,
then set up the per-user Python/Manim/LaTeX/Typst toolchain and test real output:

```powershell
npm run toolchain:setup
npm run toolchain:smoke
```

This is a setup and verification milestone, not a public installer or a
cross-platform bundle. See [the managed toolchain guide](./docs/TOOLCHAIN.md)
for scope, versions, verification, and redistribution cautions.

## Checks

- `npm run check` — backend and frontend typecheck, lint, tests, and builds.
- `npm run toolchain:setup -- --offline` — verify an existing toolchain without
  network access or changes.
- `npm run toolchain:smoke` — compile a PDF, render a Manim video, and convert
  and decode WebM with the bundled FFmpeg.
- `npm run toolchain:typst` — install or verify only the pinned Typst compiler
  and its hash-locked Touying/Fletcher/CeTZ packages.
- `npm run dev:be` — run only the local backend.
- `SLIDEFORGE_BUILDER=real` (or the PowerShell environment variable above) —
  explicitly opt into real builds; `auto` remains mock.

### Trusting a project for real builds

Real builds are **not sandboxed**: project Python, Manim and LaTeX run with your
user permissions. A project you did not create here is refused until you approve it:

```sh
npm run build --workspace backend
node backend/.build/cli/main.js trust path/to/project-or-file.pos
```

Review its code first. A folder approval covers later changes to that folder; a
`.pos` approval covers that exact file and saves made from it. The server only
listens on this computer.

## Repository layout

`frontend/` is the active React workspace; `backend/` implements local project
storage, builds, REST/SSE, and MCP. `desktop/` is the Electron shell.
`contract/` defines the API and project formats; `fixtures/` contains maintained
demo projects. `scripts/` and `toolchain/` provision and verify build tools.
`my-lecture/` is a standalone example project, not application code.

## Compatibility

The product and npm workspace namespace are Kernova Slides (`kernova-slides`
and `@kernova-slides/*`). Existing `slideforge.json` files, `.pos` packages,
their MIME type, `SLIDEFORGE_*` environment variables, including
`PAPER_OS_DESKTOP_URL`, storage keys, desktop preload bridge, and legacy
application ID remain supported. The MCP name and primary CLI are
`kernova-slides`; `slideforge` remains a CLI alias. Existing toolchains in the former
`SlideForge` data directory are detected. These names are retained only where
needed for project, installation, or integration compatibility.
Brand assets are generated reproducibly with `npm run brand:generate`.

The retired Present Studio application and superseded handoff files have been
removed. Their history remains in Git and the existing `archive/*` tags.

## License

Kernova Slides is released under the [MIT License](LICENSE). Dependencies and
build tools keep their own licenses; the bundled FFmpeg binary is GPL-3.0-or-later.
