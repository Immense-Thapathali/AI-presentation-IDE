# Kernova Slides stabilization and rebranding report

Date: 2026-12-27  
Branch: `stabilization/pos-windows-ci`

This is a focused stabilization and identity pass, not a release sign-off.
No new major features were started.

## Bugs found and fixed

- **Windows `.pos` false conflict:** `portableFile()` compared the supplied
  path byte-for-byte with `realpath()` output. Windows canonicalizes valid
  paths, so the comparison failed and `replaced()` reported a false external
  modification. This made the valid-save test fail and made the interruption
  test exit before its mocked `rename` was reached. The code now checks that
  `lstat()` identifies a regular file and retains the descriptor identity
  checks. The original assertions remain unchanged; both Windows failures pass.
- **Stale download branding:** completed handout downloads used a legacy product
  filename. Both export links now use `kernova-slides-handout.pdf`.

## Branding changes

- Updated the visible app name, welcome/workspace labels, errors, MCP
  descriptions, documentation, examples, desktop dialogs and `.pos` file
  description to **Kernova Slides**.
- Added the generated surface mark, light/dark lockups, favicon variants,
  touch icon and desktop application icon. `scripts/generate-kernova-brand-assets.py`
  regenerates the visual assets.
- Updated exported handout filenames and desktop product metadata.
- Renamed the internal npm namespace to `@kernova-slides/*`, while preserving
  `slideforge.json`, `.pos`, the existing MIME type and desktop app ID, MCP
  IDs, the `slideforge` CLI alias, `SLIDEFORGE_*` and `PAPER_OS_DESKTOP_URL`
  environment variables, and existing browser storage keys.
- Historical changelog/worklog content and retired-application history were
  not rewritten.

## Integration findings

- **Real builds are not sandboxed.** Trusted project Python/LaTeX sources run
  with the current user's permissions. Do not enable real builds for
  untrusted decks.
- **Mock output is not a real render.** The app labels mock builds; the
  packaged desktop app is intentionally mock-only and does not include the
  managed multi-gigabyte toolchain.
- **Source mapping is partial.** Typst does not currently provide click-to-source
  positions. Beamer SyncTeX can be approximate for macro-generated content,
  images, math and repeated text.
- **`.pos` portability is project-local.** Literal local assets are packaged,
  and missing references warn, but dynamic paths or arbitrary external TeX
  search paths cannot be validated as portable.
- **Real-provider coverage is incomplete.** AI tests use a fake provider; no
  live OpenAI request was made. Real compiler/Manim integration coverage
  depends on installing the managed toolchain.
- **Desktop release checks are limited.** Linux directory packaging succeeded.
  Electron packaging warned that ASAR is disabled and root package description
  and author metadata are missing. The Electron smoke test could not start in
  this root-run environment because Electron requires its sandbox; the sandbox
  was not disabled. Windows/macOS desktop packaging and Apple silicon were not
  verified.
- No repository license file was found; select a license before public
  distribution rather than assuming one.

## Test results

| Environment | Result |
|---|---|
| Linux, Node 26.13.1 | `npm run check`: backend 115 passed, 0 failed, 10 skipped; frontend 62 unit tests and 30 Chromium E2E tests passed; typecheck, lint, formatting and builds passed. |
| Linux, Node 22.24.0 | Backend `check` passed: 115 passed, 0 failed, 10 skipped. |
| Linux, Node 24.24.0 | Backend `check` passed: 115 passed, 0 failed, 10 skipped. |
| Windows, Node 22 | Full workspace check passed in CI run 52136539516; both formerly failing `.pos` tests passed. Later runs 52137758348 and 52138604566 failed in the Windows Chromium E2E suite. |
| Combined rebrand + fix branch CI | Run 52136539516 passed all required jobs. Runs 52137758348 and 52138604566 failed only the Windows workspace check; Linux Node 22/24 backend, frontend, API/contracts and security/dependency jobs passed in 52138604566. |
| macOS | Not run. |

The 10 local backend skips are real-toolchain integration tests: compiled
Beamer/Typst previews and decks, Manim/Python builds, compiler-backed
click-to-source and toolchain integrity. They are reported as skipped because
the managed toolchain is not installed here; they are not counted as passes.
No physical OS matrix or macOS validation is claimed.

The Windows Chromium accessibility test timed out while opening a file with
the keyboard in runs 52137758348 and 52138604566. The uploaded trace from the
latter shows the `002-magnetic-flux` tree expanded, but the editor still
displayed `slides/001-title/slide.tex` when the test expected
`slides/002-magnetic-flux/slide.tex`. No browser console or failed-network
errors were recorded. The regression is narrowed to the keyboard-open/editor
activation transition, but its underlying cause is not yet established; the
test remains unchanged. The affected tests pass in the local Linux run, which
does not verify Windows behavior. Windows CI is therefore not green.

The dedicated `parallel_validation`, CodeQL and repository-path secret scanning
tools were unavailable in this session. CI's security/dependency job passed;
that does not substitute for those separate checks.

## Prioritized next tasks

1. Run the managed-toolchain suite on supported Linux and Windows systems, and
   macOS when available; record actual compiler and renderer versions.
2. Diagnose and fix the repeated Windows keyboard-open/editor activation E2E
   failure, then require a green Windows CI run.
3. Pilot one representative STEM deck end-to-end in Beamer and Typst: create,
   edit, import assets, build, inspect diagnostics, export PDF, present, then
   save/reopen `.pos`.
4. Keep feature work paused while bug reports from that pilot are triaged.
5. Before inviting untrusted projects or distributing broadly, design and test
   OS-level isolation for real builds.
6. Decide the license and supported OS/release policy before publishing
   installers.
