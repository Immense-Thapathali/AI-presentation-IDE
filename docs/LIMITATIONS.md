# Known limitations

The single, current list of what Kernova Slides cannot do or has not proven.
Last checked against the code and CI on 2027-01-01 (`0.4.0-alpha.1`).

**Status: alpha, for trusted local projects only. Not ready for general release.**

How to use this file:

- Check here before claiming that a platform or feature works.
- When you fix a limitation, delete its entry and add a `CHANGELOG.md` line.
- When you find one, add it here, not in the worklog or a pull request only.
- "Unverified" means nobody has seen it work. It does not mean it is broken.

## 1. Release blockers

### 1.1 Real builds are not sandboxed

- **Limit:** real mode runs project Python, Manim and LaTeX with the user's own
  permissions. Trust approval is consent, not isolation.
- **Where:** `backend/src/builders/real-builder.ts`,
  `backend/src/core/project-trust.ts`.
- **Rule:** never enable real builds automatically and never weaken the trust
  check. Mock mode stays the default.
- **Done when:** builds run under OS-level isolation, with tests showing that a
  hostile project cannot read files outside its workspace or use the network.

### 1.2 macOS on Apple silicon is unverified

- **Limit:** no Apple silicon result exists. Intel passed setup, offline check,
  smoke and backend checks in "Managed toolchain" run 53135665168 on
  `macos-15-intel`; the `macos-15` (Apple silicon) job in that run was cancelled.
- **Why:** in two earlier failed "Managed toolchain" runs (52556103130 and
  52554137870), both macOS jobs ended with "The job was not acquired by Runner
  of type hosted even after multiple attempts". They ran no steps.
- **Next step:** start the workflow manually with `macos_15_arm_only`, or use
  another Apple silicon runner.
- **Done when:** setup, offline check, smoke and backend checks pass on Apple
  silicon too.

### 1.3 There is no project license

- **Limit:** the repository is public but has no license file.
- **Next step:** the owner must choose one. Agents must not pick it.

### 1.4 The toolchain cannot be redistributed yet

- **Limit:** supplementary TeX packages are not pinned by version or hash, so
  the TeX install is not reproducible. FFmpeg (GPL), TeX Live, PyAV codecs and
  native libraries need a licensing and source-offer review.
- **Where:** `scripts/toolchain-setup.mjs`, `toolchain/versions.json`,
  [TOOLCHAIN.md](./TOOLCHAIN.md).
- **Done when:** every TeX package is hash-locked, as the Typst packages already
  are in `toolchain/typst-packages.lock.json`, and the owner approves the review.

## 2. Desktop app

- **Mock builds only.** The packaged app forces `SLIDEFORGE_BUILDER=mock` in
  `desktop/main.mjs` and ships no toolchain. This is deliberate until 1.4 is
  resolved. Real builds need a source checkout.
- **Linux AppImage only.** There are no Windows or macOS installers. Native file
  dialogs and file associations are untested on those systems.
- **Electron isolation is checked through the development launcher only.**
  `npm run desktop:smoke` does not cover the packaged AppImage or macOS. CI runs
  it on Linux; it has also passed once on a local Windows x64 checkout. Next
  step: run the packaged app with `--smoke-test` in CI.
- **Packaging warnings.** `asar` is disabled and `desktopName` is unset.
- **Old identifiers remain.** `com.paper-os.desktop`, the `.pos` MIME type and
  the old data path are kept so existing installs keep working. Do not rename
  them without a migration.

## 3. Slides and export

- **Text edits show in the preview only after a rebuild.**
- **The text fields cover plain text only.** Formulas, code, TikZ, tables and
  custom commands must be edited in the source. Headings, box titles and
  captions take their look from the theme, and there is no paragraph spacing
  control.
- **Non-Latin text may not build with pdfLaTeX.** Greek, Devanagari or Chinese
  typed into a text field can need another LaTeX compiler, a font or Typst.
  Unverified.
- **Text field edits have not been compiled by real LaTeX or Typst.** Tests check
  the written source and mock builds only.
- **A4 and Letter exports lose links.** Slide pages are embedded scaled onto the
  paper, which drops link annotations. "Slide size" keeps them.
- **PDF export cannot remove backgrounds or styling.** They are part of each
  compiled slide, so there is no option for it.
- **Deck slide numbers are overlays and can cover content** that reaches the
  bottom edge. Beamer's own page number and navigation symbols are hidden (after
  a rebuild) while numbering is on, but counters written by a custom theme or by
  Typst slide source are not, so those decks can show two numbers. MCP
  `render_preview` images have no numbers.
- **Older app versions cannot open a project that has slide number settings.**
- **Some characters become `?` on placeholder pages.** Titles and captions of
  video and interactive slides use a standard PDF font without, for example,
  Greek or Devanagari. The same applies to mock slide pages. See `fitText` in
  `backend/src/core/fit-text.ts`. Next step: embed a
  Unicode font.
- **Interactive slides do not run in the editor.** The editor shows their still
  image; they run only in the slide show.
- **Videos and interactive slides are static in PDF.** They export as a poster or
  fallback image.
- **Click-to-source is Beamer-only and approximate.** Typst 0.15.1 exposes no
  source positions for PDF output. In Beamer, images and most math open at
  `\begin{frame}`. See [SLIDE_ENGINES.md](./SLIDE_ENGINES.md).
- **Some Touying features fail offline**, such as `mitex` and `meander`, because
  their packages are not vendored.
- **A successful build can still overflow the slide.** Check the preview.
- **REST and MCP servers in separate processes do not lock each other.**
  Simultaneous slide changes can conflict (`backend/src/core/project-lock.ts`
  only covers one process).
- **Damaged checkpoints are hidden** from the list without a warning.
- **Undo of large videos uses disk space.** The copies are kept in
  `.slideforge/checkpoints`.
- **Very large speaker notes (over about 60 KB) may not save on exit**, because
  the browser limits requests sent while a page closes. Unverified.
- **`.pos` checks only literal asset paths.** Dynamic paths and files found
  through external TeX search paths are not detected.

- **Build time estimates are rough.** The starting costs for each slide type are
  guesses, not calibrated on a real toolchain; only mock builds were measured.
  Estimates improve after a few lower-quality renders on the same computer.
- **Heavy-slide detection only reads the source.** It looks for very large loop
  and sample counts, so it can miss slow code or flag harmless code. A warning
  does not change build time limits.
- **Timings from concurrent builds include contention**, which can skew later
  estimates.
- **A successful build closes the console**, even if you opened it while the
  build ran.

## 4. AI assistant

- It edits **one text slide at a time**. It cannot generate a deck or edit video
  or interactive slides.
- OpenAI is the only provider, and no live request has been tested. Automated
  tests use the fake provider in `backend/src/ai/fake.ts`.
- **Undo AI edit** is lost when the backend restarts, because the record is held
  in memory in `backend/src/ai/routes.ts`.

## 5. Smaller gaps

- The console keeps only the last 500 log lines, so a large Build all drops the
  output of its early slides (`frontend/src/store/workspace.ts`).
- Beamer reports errors inside a frame at `\end{frame}`. Only undefined control
  sequences are mapped back to the line that uses the command.
- `npm run dev` with `SLIDEFORGE_BUILDER=real` refuses to build its demo decks,
  because they are fresh untrusted temporary copies. Open a trusted folder.
- If the backend is force-killed, a running build process can survive it.
- There is no large-deck performance benchmark.
- Slide show keys were checked in Chromium only, not with a physical clicker or
  in the desktop app. F5 during a show (some clickers send it) is left to the
  browser, and reloading ends the show. The presenter view forwards only next
  and previous keys.
- Browsers keep Ctrl+N (use Alt+N) and may take Ctrl+Shift+P, Ctrl+Shift+B/D or
  Ctrl+J first. macOS may take ⌘↑↓. Shortcuts were checked in Chromium only, not
  in the desktop app or on a Mac.
- A custom shortcut may not reach the slide show while an interactive slide has
  the focus, because only a fixed set of keys is forwarded from its frame.
- Slide undo is held by the page and the backend: it is lost on reload or
  restart, keeps 50 deleted slides or 32 MB, and does not restore build output.
  Section creation and deletion are not undoable. Slide copy and cut use an
  internal clipboard.
- Slides are source files, so there is no object grouping, stacking, nudging,
  grid, guides or rulers.
- The optional MCP terminal is not sandboxed. It is off unless
  `SLIDEFORGE_ENABLE_TERMINAL=1`.

## 6. CI and test environment traps

- **Runs held at `action_required` need a maintainer's approval.** They have not
  run, so do not report them as passed or failed.
- **"Managed toolchain" has path filters.** Changes to `backend/src/engines/**`,
  `backend/src/core/build-service.ts` or `backend/src/core/deck-assembler.ts`
  alone do not start real Beamer and Typst builds. Start it manually for those.
- **Real-build tests skip silently** without the toolchain. Set
  `SLIDEFORGE_REQUIRE_TOOLCHAIN=1` to make them fail instead. The SyncTeX tests
  also need the TeX bin directory on `PATH`.
- **Demo fixture mock hashes depend on line endings.** Build input hashes use raw
  file bytes, so a CRLF and an LF checkout can disagree on which slides are
  stale.
- **Electron and Chromium previews refuse to run as root** with their sandbox on.
  Run them as another user; never add `--no-sandbox`. As root in a container,
  copy the repository to a directory owned by that user, install there, then:

  ```bash
  runuser -u nobody -- env HOME="$PWD/.home" xvfb-run -a npm run desktop:smoke
  ```

- **WebGL tests fail where WebGL is unavailable** with "Error creating WebGL
  context". This affects one test in `backend/test/mcp.test.mjs` and one in
  `frontend/tests/interactive-sandbox.spec.ts`. `npm run desktop:smoke` skips its
  WebGL check and says so; Linux CI runners block WebGL, so the Electron WebGL
  check has only run on Windows. Confirm on an unmodified checkout before
  blaming your change.
- **The Linux CI Electron smoke test sometimes timed out starting a canvas
  slide** (2 of 6 runs before 2027-01-01). CI now runs it without GPU
  acceleration (`KERNOVA_SMOKE_DISABLE_GPU=1`), which passed the one run tried
  so far. If it fails again, the cause is still open.

## Suggested order

1. Get an Apple silicon macOS result (1.2).
2. Smoke-test the packaged app in Electron (section 2).
3. Keep links in A4 and Letter exports (section 3).
4. Owner decisions: license (1.3) and toolchain redistribution (1.4).
5. Design build isolation (1.1) before accepting untrusted projects.
