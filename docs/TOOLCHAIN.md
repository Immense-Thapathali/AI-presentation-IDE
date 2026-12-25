# Managed build toolchain

## First milestone: Windows x64

The managed toolchain installs into a versioned per-user directory and does not
modify the machine's `PATH` or use the system Python:

```powershell
npm run toolchain:setup
npm run toolchain:setup -- --offline
npm run toolchain:smoke
```

By default, files are installed below
`%LOCALAPPDATA%\SlideForge\toolchains\windows-x64\<toolchain-version>`.
Set `SLIDEFORGE_TOOLCHAIN_HOME` to override the install root. The setup command downloads pinned release archives whose SHA-256 hashes are
recorded in `toolchain/versions.json`; the uv lockfile includes hashes for
Python package artifacts. A successful setup writes `manifest.json` last. Running setup again
validates the installed executables and exits without network access. The
`--offline` flag makes that idempotency check explicit and refuses repairs that
would require downloads.

Pinned Windows milestone:

- uv 0.14.0
- CPython 3.13.18, managed by uv
- Manim Community 0.22.1, PyAV 19.1.0, ManimPango 0.7.1, Matplotlib 3.11.2,
  pypdf 6.6.2
- TinyTeX-1 2026.12.04
- FFmpeg from the `ffmpeg-static` 5.3.0 npm dependency

The verified TinyTeX archive does not include all packages required by Manim
and the demo project. Setup updates TinyTeX's package manager and installs
`babel-english`, `beamer`, `dvisvgm`, `grfext`, `pgf`, `pgfplots`, `preview`,
and `standalone`. Those TeX package revisions are currently resolved from its
configured repository rather than individually locked; this is a remaining
reproducibility limitation. During local setup, `tlmgr` also reported that the
repository was not verified because GPG was unavailable. SlideForge does not
independently hash-pin the package manager update or these supplementary TeX
packages, so the TeX installation is not yet a fully verified, reproducible
bundle.

The setup output records downloaded release archive bytes, the uv cache
footprint, installed directory size, and elapsed setup time. The uv cache
footprint is an estimate of package/runtime download size, not a network
packet-level measurement.

## Smoke test scope

`toolchain:smoke` uses temporary files under a path containing spaces and a
non-ASCII character. It:

1. Compiles a one-page equation PDF with shell escape disabled and uses pinned
   `pypdf` to verify the extracted text and page count.
2. Renders a low-quality Manim scene using both Pango `Text` and LaTeX
   `MathTex`; PyAV checks that the MP4 is 854x480 and has non-zero duration.
3. Converts the MP4 to VP9 WebM with the bundled FFmpeg, then decodes the whole
   file to a null output and checks the video stream with PyAV.

The toolchain smoke test does not execute project source. To build the
checked-in project formats, set `SLIDEFORGE_BUILDER=real` before starting the
backend. In that explicit mode, LaTeX templates and figure sources are compiled
and Manim scenes are rendered in temporary workspaces; outputs are copied into
the slide's `build/` directory. Subprocesses have timeouts, can be cancelled,
and LaTeX runs with shell escape disabled and restricted input/output paths.
Real mode executes Python source with the current user's permissions and is not
an OS sandbox. Only enable it for projects whose source you trust. `auto`
continues to select mock mode.

The REST health endpoint reports each component as `ready`, `missing`, or
`broken`, includes version/path where available, and provides a diagnostic for
missing or broken tools. Python, Manim and LaTeX are detected only from the
managed toolchain. FFmpeg is resolved from the app's pinned npm package, not
from system `PATH`.

Video previews use Manim's low preset (854x480 at 15 FPS). Presenter renders
use the high preset (3840x2160 at 60 FPS); their poster image is kept smaller
for faster loading. High-quality rendering is available only after the current
scene source has been reviewed and verified.

## Scope and release cautions

This milestone does not provide macOS/Linux toolchains, a desktop installer, or
an offline distributable. macOS/Linux need native wheel builds and CI
verification. Before redistributing any toolchain binaries publicly, review
the licenses and source-offer obligations for TinyTeX/TeX Live, FFmpeg,
PyAV's bundled codecs, and native dependencies. FFmpeg is GPL-licensed in this
dependency set; public or commercial redistribution needs a deliberate legal
review.

The Windows toolchain CI workflow runs setup, the offline idempotency check, the
real-output smoke tests, and workspace checks on a clean Windows runner when
toolchain files change.

## Local Windows x64 validation

On 2026-12-25, setup fetched and SHA-256-verified the 15.1 MiB uv archive and
70.4 MiB TinyTeX archive. The successful setup run took 38.4 seconds with those
archives already cached; this is not a cold-download timing. The installed
toolchain occupied 1,497.2 MiB including its 666.0 MiB uv cache, or 1,576.2 MiB
including the app's bundled FFmpeg.

The offline setup check passed. The smoke test produced a 30.1 KiB one-page PDF,
a 854x480 Manim MP4, and a decoded VP9 WebM; it ran from a temporary directory
with spaces and a non-ASCII character. A rebuilt backend health request reported
Python, Manim, LaTeX, and FFmpeg as `ready`, while builder mode correctly
remained `mock`. `npm run check` passed 43 backend tests and 11 frontend tests;
three symlink tests were skipped because this Windows account cannot create
symlinks.

## Explicit real-builder validation

The real-builder integration test uses only the checked-in demo project and
requires the managed Windows toolchain. It compiles the TikZ illustration and
the Matplotlib figure, then renders the checked-in Manim scene and creates a
poster. This test is skipped on non-Windows hosts and when the managed
toolchain is not ready.

The integration test passed on Windows x64: it built the demo's TikZ figure PDF,
Matplotlib figure PNG, Manim MP4, and video poster. The same `npm run check`
reported 43 passing backend tests, 11 passing frontend tests, and three
symlink-related skips. The real builder remains opt-in and does not sandbox
Python source at the OS level.
