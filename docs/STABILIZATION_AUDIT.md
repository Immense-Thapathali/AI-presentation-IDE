# Kernova Slides stabilization and rebranding report

Date: 2026-12-28
Branch: `rebrand/kernova-slides`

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
- **Windows Typst source locations:** a Windows-produced short diagnostic path
  was retained as an error but lost its line and column. The parser now accepts
  path prefixes containing colons and resolves them against the project; a
  regression test covers extended-length Windows paths.

- **Opened file replaced by slide 1:** the source editor loads lazily, and on
  mounting it switched back to the selected slide, overriding a file already
  opened (for example from project search). This is the likely cause of the
  intermittent Windows browser failures. It now keeps the opened file.
- **Unapproved project code (security):** real builds ran a project's
  Python/Manim/LaTeX without consent. Real builds now require project approval.
- **Unauthenticated network exposure (security):** the server could bind beyond
  loopback without authentication. It is now loopback-only.
- **Oversized inserted images:** images overflowed the slide. Inserted snippets
  are now size-bounded in Beamer and Typst.
- **Saved talk refused to build:** saving a trusted folder as `.pos` did not
  carry its approval. It now does.
- **Tests touched real user data:** backend tests wrote to the developer's trust
  store. They now use a temporary file.

## End-to-end workflow test

Run on Linux, one slide per engine: create, edit, import an image, real build,
preview, PDF export, save `.pos`, open another project, reopen, rebuild. Beamer
was driven through the UI (including a server restart); Typst through the HTTP
API. Both passed. An unapproved `.pos` was refused with a visible message. This
used system TeX and a hand-assembled toolchain, not the managed download, and
did not cover presenting, video slides or Windows/macOS.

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
  with the current user's permissions. Approval is consent, not isolation; do
  not approve untrusted decks.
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
| Standard CI, commit `5123d78` | Run 52215781620 passed: frontend, API/MCP contracts, security/dependency checks, Linux backend on Node 22 and 24, and Windows workspace on Node 22. |
| Managed Windows x64, Node 22 | Run 52215784210 job 161469949199 passed setup, offline verification, real PDF/Manim/FFmpeg smoke tests, and backend checks: 120 passed, 0 failed, 6 skipped. Real Beamer and Typst builds and source-diagnostic mapping passed. |
| Managed Ubuntu x64, Node 22 | Run 52215784210 job 161469949485 passed setup, offline verification, real PDF/Manim/FFmpeg smoke tests, and backend checks: 123 passed, 0 failed, 3 skipped. Real Beamer and Typst builds and source-diagnostic mapping passed. |
| macOS | Managed matrix jobs were queued and did not run; macOS is not verified. |

Both Windows `.pos` regression tests pass in the latest Windows workspace check:
the native package round-trip and process-interruption-before-publication tests
passed without changing their assertions. The Windows Chromium accessibility
trace had shown keyboard navigation reaching `002-magnetic-flux` while the
editor still showed the initial slide. The test now waits for the initial source
editor to finish loading before keyboard navigation; the latest full Windows
workspace check passed. No source-file opening behavior was changed, so this is
a test-readiness stabilization rather than a confirmed product-code fix.

The managed Linux and Windows jobs set `SLIDEFORGE_REQUIRE_TOOLCHAIN=1`, so
their real Beamer and Typst integration cases cannot pass by skipping when a
compiler is missing. Remaining skips are platform-specific tests, not the real
build integration cases.

The dedicated `parallel_validation`, CodeQL and repository-path secret scanning
tools were unavailable in this session. CI's security/dependency job passed;
that does not substitute for those separate checks.

## Prioritized next tasks

1. Run the managed-toolchain suite on supported macOS runners and record its
   results before claiming macOS support.
2. Pilot one representative STEM deck end-to-end in Beamer and Typst: create,
   edit, import assets, build, inspect diagnostics, export PDF, present, then
   save/reopen `.pos`.
3. Keep feature work paused while bug reports from that pilot are triaged.
4. Before inviting untrusted projects or distributing broadly, design and test
   OS-level isolation for real builds.
5. Decide the license and supported OS/release policy before publishing
   installers.
