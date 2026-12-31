# Cross-platform release-readiness assessment

**Status: Alpha; not ready for general release.** This assessment covers
release-readiness PR #22 at `c3f0e06`, merged to `main` as `6c5a6a1` on
2026-12-28, after the video, sections, and autoplay PRs merged. The application
remains intended for trusted local projects.

## Confirmed fixes in merged PR #22

- The documented Linux AppImage command failed in a session with a GitHub
  token: electron-builder inferred an update publisher, got no valid provider,
  and failed while creating update metadata. Setting `build.publish` to `null`
  disables publisher inference for local artifact builds. `npm run
  desktop:build` then completed, producing a 183 MiB AppImage.
- A delayed `HTMLMediaElement.play()` success could arrive after navigation
  had paused the old slide. Playback callbacks now use an epoch guard and pause
  a stale request when it resolves. A regression test covers rapid navigation
  with an unresolved play promise; another covers unavailable-video recovery.

## Platform evidence

| Platform | Verified | Evidence and limits |
|---|---|---|
| Linux x64 | Yes, for CI and packaged startup | Main CI run [52278118984](https://github.com/Immense-Thapathali/KernovaSlides/actions/runs/52278118984) passed. Managed toolchain run [52278118983](https://github.com/Immense-Thapathali/KernovaSlides/actions/runs/52278118983) passed Ubuntu setup, offline verification, real-output smoke, and required-toolchain backend checks. PR #22 validation also passed in [run 52281114392](https://github.com/Immense-Thapathali/KernovaSlides/actions/runs/52281114392); managed checks passed in [run 52281142795](https://github.com/Immense-Thapathali/KernovaSlides/actions/runs/52281142795). Locally built and launched the AppImage with its packaged renderer/backend and demo project under Xvfb using extract-and-run; native desktop integration was not tested. |
| Windows x64 | Yes, for CI and managed toolchain | The Windows workspace job in run 52278118984 passed. Windows setup, offline verification, real-output smoke, and required-toolchain checks passed in runs 52278118983 and 52281142795. No Windows Electron installer was built or exercised. |
| macOS arm64 | Not verified | The `macos-latest` job in runs 52278118983 and 52281142795 remained queued; no successful result is available. |
| macOS x64 | Not verified | The `macos-15-intel` job in runs 52278118983 and 52281142795 remained queued; no successful result is available. |

Neither macOS architecture nor Windows desktop packaging should be described as
validated. The current desktop build target is Linux AppImage only.

## Checks and coverage

On the Linux host (Node.js 26.13.1), `npm run check` passed: backend **124
passed, 0 failed, 8 skipped**; frontend **75 unit tests** and **34 Chromium E2E
tests passed**. The local toolchain was not installed, so toolchain-dependent
Beamer/Typst tests were skipped locally; real-output checks did run on Ubuntu
and Windows in the managed workflow. The AppImage smoke check confirmed that
the packaged app starts its backend, renders its UI, and opens the demo
project. The package was 183 MiB and launched with `--appimage-extract-and-run`
under Xvfb with `--no-sandbox` because the test process runs as root; this
does not validate the Chromium OS sandbox. It did not test a desktop file
manager or native file dialogs.

Existing focused coverage includes `.pos` round-trip and interrupted
publication, asset import and byte-range serving, section movement and
persistence, project path/symlink and archive validation, build cancellation,
MCP contract/happy paths, and Beamer/Typst workflows. The hosted security job
passed secret-file checks and npm production/all-dependency audits. The local
API defaults to loopback and tests reject foreign Host headers and cross-origin
writes. The opt-in MCP terminal is explicitly not sandboxed and runs commands
with the MCP process user's permissions. No cross-platform large-deck
performance benchmark was run.

## Remaining release blockers and limits

- Real mode executes trusted project LaTeX/Python/Manim with the current
  user's permissions; this is **not an OS sandbox**. Do not accept untrusted
  projects as safe to build.
- The AppImage intentionally defaults to mock builds and does not bundle the
  managed toolchain. It is not a standalone real-build distribution.
- Supplementary TeX packages are resolved from the configured repository and
  are not individually hash-pinned; the toolchain guide records a local GPG
  verification limitation. Reproducible, verified TeX distribution remains
  unfinished.
- Interactive slide isolation, network blocking, and freeze recovery are
  checked in Electron on Linux only, through the development launcher
  (`npm run desktop:smoke` in CI), not the packaged AppImage.
- No Windows or macOS desktop installer, native file dialogs, file
  associations, or packaged media workflows were validated. Linux packaging
  still warns that `asar` is disabled and `desktopName` is unset.
- Legacy branding remains in compatibility identifiers such as
  `com.paper-os.desktop`, the `.pos` MIME type, and the old per-user data path.
  Changing these needs a migration plan to preserve existing associations and
  user data.
- Review licensing and source-offer obligations before redistributing the
  managed toolchain, FFmpeg, codecs, or native dependencies.

These are verification and release-scope limitations, not reasons to weaken
project trust checks or claim unsupported platform coverage.
