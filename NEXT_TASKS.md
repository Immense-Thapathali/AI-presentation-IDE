# Next tasks

Feature work for the browser version of Kernova Slides, in priority order.
Status: `[ ]` open, `[x]` done.

## Rules for the agent

- Do one task at a time, in order, each on its own branch and pull request.
- Read `contract/README.md` first. For any API or format change, update the
  contract first, add an entry to `contract/CHANGELOG.md`, then run
  `npm run generate:api --workspace @kernova-slides/frontend`.
- Support both Beamer and Typst decks unless a task says otherwise.
- Keep `HttpApiClient` and `MockApiClient` in step.
- Reuse the existing path-safety, storage and UI components.
- Never enable real builds automatically. Mock mode stays the default.
- Add focused tests. `npm run check` must pass before a task is marked done.
- Tick the task here and update `CHANGELOG.md` when it is finished.

Out of scope for now: desktop packaging, PPTX export, real-time collaboration.

## [x] 1. Asset import

**Goal:** drag, paste or pick an image and have it appear in the slide.

**Current state**

- `/api/files` reads and writes UTF-8 text only (`backend/src/server/app.ts`),
  and the server body limit is 2 MiB.
- `ProjectStore.writeBinaryAtomic` already exists.
- Drag handling in `SourceExplorer.tsx` is for reordering slides; keep it working.
- `.pos` packages already carry files under `assets/`.

**Build**

- [x] First confirm how real builds resolve `assets/` paths in each engine, for
      single-slide previews and full deck builds. Fix resolution if needed.
- [x] Add an upload endpoint that writes to `assets/`, with its own size limit.
      Do not raise the global limit.
- [x] Accept PNG, JPEG and PDF. Check file contents, not just the extension.
      Leave SVG out: Beamer needs conversion, and SVG can carry scripts.
- [x] Sanitize names, and never silently overwrite an existing file.
- [x] Support drop and paste in the editor, plus an "Insert image" command.
- [x] Insert `\includegraphics` for Beamer or `image()` for Typst at the cursor.

**Done when**

- An imported image renders in a real build with both engines.
- It survives a `.pos` save and reopen.
- Tests cover oversized files, wrong types, name collisions and path traversal.

## [x] 2. Built-in AI panel

**Goal:** prompt, review the proposed edit, preview it, then accept or undo.
Depends on task 1 only for image-related prompts.

**Current state**

- AI works only through external MCP agents (`backend/src/mcp/`).
- `CheckpointService` in `backend/src/mcp/checkpoints.ts` can create, list and
  restore checkpoints. It is not exposed in the UI.

**Build**

- [x] Put a provider interface in the backend, starting with one provider and a
      fake one for tests. Ask the owner which provider to use before starting.
- [x] Keep API keys in the backend only. Never put them in the project, `.pos`
      files, logs, browser storage or API responses.
- [x] Tell the user what content is sent to the provider, and require opt-in.
- [x] Send the selected slide, deck template and current diagnostics as context.
- [x] Return a proposal and show it as a diff. Write nothing before Accept.
- [x] Reject a stale proposal if the source changed after it was generated.
- [x] Create a checkpoint before applying, and offer Undo through restore.
- [x] Support streaming, cancel and clear error messages.
- [x] Add "Fix this error" to build problems.

**Done when**

- Edit, reject, accept and undo work on Beamer and Typst slides.
- Unsaved editor changes are never lost.
- Generated source is not run in real mode without user action.
- Automated tests use the fake provider and need no network or key.

**First version:** edits to the selected slide only. Whole-deck generation is later.

## [x] 3. Slide layouts and snippets

**Goal:** start a slide without writing boilerplate.

**Build**

- [x] Offer layouts in the new-slide flow: title and content, two-column,
      figure with caption, equation, theorem, code and section.
- [x] Provide a Beamer and a Typst version of each.
- [x] Add an "Insert snippet" command to the command palette.
- [x] Use only packages already in the managed toolchain.

**Done when**

- Every layout compiles in both engines without overfull warnings in Beamer.
- Blank slides are still available, and existing API clients still work.

## [x] 4. Editor help

**Goal:** faster, less error-prone source editing.

**Current state:** `SourceEditor.tsx` uses CodeMirror 6. No autocomplete or
search setup was found.

**Build**

- [x] Find and replace in the current file.
- [x] Autocomplete for common Beamer and Typst commands, and `assets/` paths.
- [x] Project-wide text search that opens the matching file and line.
- [x] Skip binaries, build output and `.slideforge/`; cap the result count.

**Done when**

- All three work from the keyboard and are listed in the shortcuts help.
- New shortcuts do not clash with existing ones.

## [x] 5. PDF click-to-source

**Goal:** click the preview and jump to the matching source line.

**Build**

- [x] Beamer: use SyncTeX, and map wrapper-file lines back to `slide.tex`.
- [x] Typst: investigate whether the pinned CLI exposes source positions. If it
      does not, ship Beamer alone and record the limitation here.
- [x] Reject any mapped path outside the project.
- [x] Hide or explain the action for mock builds and stale previews.

**Done when**

- Clicking text in a real Beamer preview opens the right file near the right line.
- Clicking an unmapped area does nothing harmful.

**Limitations**

- Typst decks are not supported. Pinned Typst 0.15.1 has no source map for PDF
  output: `typst compile` has no such option, and introspection (`typst eval`)
  reports page positions of elements but no source file or line.
- SyncTeX attributes a whole Beamer frame to its `\end{frame}` line. The word
  under the click recovers the line; images, most math and generated text land
  on `\begin{frame}`. See `docs/SLIDE_ENGINES.md`.

## [x] 6. Interactive slide format

**Goal:** add an engine-independent HTML Canvas slide type without creating a
new deck engine.

**Build**

- [x] Store `slide.js`, `fallback.png`, and bounded number, boolean, and select
      declarations in the project format.
- [x] Update Beamer/Typst contracts, REST and MCP slide creation, and both API
      clients.
- [x] Preserve and validate interactive assets in `.pos` packages.
- [x] Use the fallback image for PDF export and when isolated rendering is
      unavailable.

**Done when**

- Existing projects remain compatible and interactive slides round-trip
  through `.pos`.
- Focused backend and frontend tests pass.

## [x] 7. Sandboxed interactive runtime

**Goal:** execute slide JavaScript without granting access to the parent app.

**Build**

- [x] Use an iframe with `sandbox="allow-scripts"` and never
      `allow-same-origin`; enforce a CSP that blocks network access.
- [x] Send validated parameters with `postMessage` and surface JavaScript
      errors in diagnostics.
- [x] Allow a frozen or crashed slide to be reset; run user code in a dedicated
      worker so synchronous loops cannot block the app renderer.
- [x] Verify sandbox isolation, blocked network access, diagnostics, and freeze
      recovery in Chromium browser E2E tests.
- [x] Verify isolation and recovery in Electron.

**Validation limitation**

- `npm run desktop:smoke` runs in CI on Linux with Electron's sandbox enabled.
  It must run as a non-root user; do not work around that with `--no-sandbox`.
- It covers the development launcher, not the packaged AppImage. Windows and
  macOS Electron remain unverified.

## [ ] 8. Interactive controls and presenter sync

**Goal:** generate slide controls from declared parameters.

**Build**

- [x] Generate bounded number, boolean, and select controls from validated
      declarations.
- [x] Synchronize presenter control changes to the audience and presenter
      interactive canvases.
- [x] Keep fallback PNGs as the PDF representation.

Parameter edits are per-presentation session values; saved declaration defaults
remain unchanged.

## [x] 9. Interactive MCP operations

**Goal:** support preflight and interactive preview through MCP.

**Build**

- [x] Add `preflight_deck` with project trust, toolchain, and per-slide
      readiness reporting.
- [x] Reuse the existing `export_pdf` MCP tool; interactive slides retain their
      fallback PNG in PDF output.
- [x] Extend `render_preview` to run interactive slides at validated parameter
      values and return JavaScript errors or the fallback PNG on runtime errors.
- [x] Use sandboxed Playwright Chromium with network-blocking context routing;
      the Node 22 CI job installs Chromium and verifies a real preview.
- [x] Keep Electron isolation and recovery testing in task 7.

## [x] 10. Interactive demos

**Goal:** provide a 2D wave example using amplitude, frequency, and phase.

**Build**

- [x] Add an interactive 2D wave to the default demo deck with amplitude,
      frequency, and phase controls, a static PNG fallback, and coverage for
      fixture validity, MCP rendering, and PDF deck assembly.

## [x] 11. Three.js interactive slides

**Goal:** add local, network-independent 3D support after steps 6–10.

**Build**

- [x] Bundle the approved Three.js dependency locally and support WebGL.
- [x] Add mouse/touch orbit and zoom, reset view, and audience camera sync.
- [x] Pause off-screen animation-frame callbacks and free GPU resources on exit.
- [x] Use the fallback PNG when WebGL is unavailable and in PDF export.
- [x] Add a 3D wave demo with amplitude, frequency, and phase.

**Validation limitation:** the Electron smoke test in task 7 uses a 2D canvas
slide. WebGL rendering is covered in Chromium but not in Electron.

## After these tasks

Freeze features, run CI on every change, and do a dedicated bug-hunting pass.
Open limitations and the suggested order of work are in
[docs/LIMITATIONS.md](./docs/LIMITATIONS.md).

Bug-hunting pass (in progress):

- [x] Cancelling a running build left the slide showing "Building".
