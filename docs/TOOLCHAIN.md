# Managed build toolchain

## Native prerequisites

Use Node.js 22 and run `npm ci` in the repository. Use a native Node build
matching your machine architecture. Setup checks native build dependencies
before downloading on Unix and never runs a system package manager.

- **Windows x64:** no extra build dependencies.
- **Linux x64 (glibc):** on Ubuntu 24.04 / Debian, run
  `sudo apt install build-essential pkg-config libcairo2-dev libpango1.0-dev tar xz-utils perl`.
  Minimal images also need CA certificates and a usable font (e.g. `fonts-dejavu-core`).
- **macOS arm64 or Intel:** install Xcode Command Line Tools
  (`xcode-select --install`), then `brew install cairo pkg-config`.
  Use macOS 14 or later on Apple silicon for the pinned PyAV wheel.
  Homebrew no longer provides Intel Cairo bottles, so it may build from
  source. The `macos-15-intel` CI job instead uses a SHA-256-pinned
  micromamba binary to install conda-forge Cairo in an isolated prefix and
  exposes it via `PKG_CONFIG_PATH` and `LDFLAGS`. It still uses uv Python.

The existing universal `toolchain/python/uv.lock` covers these targets. For
CPython 3.13, [Pycairo 1.29.2](https://pypi.org/project/pycairo/1.29.2/#files)
builds from source on both Unix systems; [ManimPango 0.7.1](https://pypi.org/project/ManimPango/0.7.1/#files)
needs Pango headers on Linux but ships both Mac wheels. Intel Mac also builds
ModernGL from source. [PyAV 19.1.0](https://pypi.org/project/av/19.1.0/#files)
ships `cp312-abi3` wheels compatible with 3.13 on all three Unix targets.
No system Python, TeX Live or FFmpeg installation is needed.

## Installation

The managed toolchain installs into a versioned per-user directory and does not
modify the machine's `PATH` or use the system Python:

```powershell
npm run toolchain:setup
npm run toolchain:setup -- --offline
npm run toolchain:smoke
```

New default installation directories:

- Windows: `%LOCALAPPDATA%\Kernova Slides\toolchains\windows-x64\<version>`
- Linux: `$XDG_DATA_HOME/Kernova Slides/toolchains/linux-x64/<version>`, with
  `~/.local/share` as the default data directory
- macOS: `~/Library/Application Support/Kernova Slides/toolchains/<platform>/<version>`,
  with `macos-arm64` or `macos-x64`

Existing toolchains under the former `SlideForge` directory are detected as a
compatibility fallback. Set `SLIDEFORGE_TOOLCHAIN_HOME` to override the
**entire** installation directory for setup, smoke, and the backend. The setup
command downloads pinned release archives whose SHA-256 hashes are
recorded in `toolchain/versions.json`; the uv lockfile includes hashes for
Python package artifacts. A successful setup writes `manifest.json` last. Running setup again
validates the installed executables and exits without network access. The
`--offline` flag makes that idempotency check explicit and refuses repairs that
would require downloads.

Pinned components:

- [uv 0.14.0](https://github.com/astral-sh/uv/releases/tag/0.14.0):
  Windows MSVC zip, Linux `x86_64-unknown-linux-gnu` or macOS
  `aarch64-apple-darwin` / `x86_64-apple-darwin` tarballs
- CPython 3.13.18, managed by uv
- Manim Community 0.22.1, PyAV 19.1.0, ManimPango 0.7.1, Matplotlib 3.11.2,
  pypdf 6.6.2
- [TinyTeX-1 2026.12.04](https://github.com/rstudio/tinytex-releases/releases/tag/v2026.12.04):
  Windows executable, Linux x86_64 or universal Darwin `.tar.xz`
- FFmpeg from the `ffmpeg-static` 5.3.0 npm dependency

The verified TinyTeX archive does not include all packages required by Manim
and the demo project. Setup updates TinyTeX's package manager and installs
`babel-english`, `beamer`, `dvisvgm`, `fontspec`, `grfext`, `lm`, `lm-math`,
`lualatex-math`, `luahbtex`, `luaotfload`, `pgf`, `pgfplots`, `preview`,
`standalone`, `unicode-math`, and `xetex`. Those TeX package revisions are currently resolved from its
configured repository rather than individually locked; this is a remaining
reproducibility limitation. During local setup, `tlmgr` also reported that the
repository was not verified because GPG was unavailable. Kernova Slides does not
independently hash-pin the package manager update or these supplementary TeX
packages, so the TeX installation is not yet a fully verified, reproducible
bundle.

The setup output records downloaded release archive bytes, the uv cache
footprint, installed directory size, and elapsed setup time. The uv cache
footprint is an estimate of package/runtime download size, not a network
packet-level measurement.

## LaTeX compilers

Beamer decks can select `pdflatex` (default), `xelatex` or `lualatex`. Setup
records all three; toolchain status reports each under `latexCompilers`, and
`latex` remains the pdfLaTeX status. A manifest without `xelatex`/`lualatex`
paths derives them from `texBin`. Re-running setup on an older install adds the
new packages (network required; `--offline` leaves the install unchanged, and a
failed upgrade keeps the existing manifest). pdfLaTeX is still required for
TikZ figures.

## Typst

Setup also installs Typst for Typst decks into `<install root>/typst`, even when
the rest of the toolchain is already present (`npm run toolchain:typst` runs this
step alone; add `--offline` to verify only):

- Typst 0.15.1 release archives, SHA-256 pinned per platform in
  `toolchain/versions.json` (`platforms.<key>.typst`).
- touying 0.8.1, fletcher 0.6.0, cetz 0.5.3, oxifmt 1.0.0 and uniwarn 0.1.1
  from `typst/packages` at the commit pinned in `versions.json`; every file is
  listed with its SHA-256 in `toolchain/typst-packages.lock.json` and verified on
  download. Builds read them via `--package-path` and never download packages.
- `typst/manifest.json` is written last. Backend health re-runs
  `typst --version` and re-hashes all vendored files.

Maintainers regenerate the lock with `npm run toolchain:typst-lock` after
changing the pins (uses the GitHub API; set `GITHUB_TOKEN` to avoid rate limits).

## Smoke test scope

`toolchain:smoke` uses temporary files under a path containing spaces and a
non-ASCII character. It:

1. Compiles a one-page equation PDF with shell escape disabled and uses pinned
   `pypdf` to verify the extracted text and page count. Also compiles LaTeX to DVI.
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

The Kernova Slides Electron AppImage is a desktop application installer, but it does
not include this managed build toolchain. It starts in mock mode and does not
claim to be an offline LaTeX/Manim distribution. Before redistributing any
toolchain binaries publicly, review
the licenses and source-offer obligations for TinyTeX/TeX Live, FFmpeg,
PyAV's bundled codecs, and native dependencies. FFmpeg is GPL-licensed in this
dependency set; public or commercial redistribution needs a deliberate legal
review.

The managed toolchain workflow (`toolchain-windows.yml`) runs setup, the
offline check, smoke tests and backend checks on Ubuntu, macOS (Apple silicon
and Intel), and Windows. Every platform sets `SLIDEFORGE_REQUIRE_TOOLCHAIN=1`
while running backend checks so real Beamer and Typst integration tests fail
instead of silently skipping when managed tools are missing.

## Linux x64 validation

On 2026-12-27, Ubuntu 24.04 x64 with Node 22.24.0 passed setup, offline
verification, PDF text and DVI checks, the 854x480 Manim render, and VP9
conversion and full decode. All 67 backend tests passed, including the
real demo build. The local install used `apt-get install --no-install-recommends
libcairo2-dev libpango1.0-dev pkg-config build-essential` (Perl, tar and xz
were present). With the default TeX repository unreachable by DNS locally,
the managed `tlmgr` used an unpacked, SHA-256-checked
[TinyTeX-2 daily archive](https://github.com/rstudio/tinytex-releases/releases/tag/daily)
as a local repository for supplementary packages. The base install remained
the pinned TinyTeX-1. The [Ubuntu CI job](https://github.com/Immense-Thapathali/AI-presentation-IDE/actions/runs/52041381049/job/160910694404)
also passed setup, offline, smoke and real demo checks using the default
online repository.

## macOS validation

On 2026-12-27, the [Intel runner](https://github.com/Immense-Thapathali/AI-presentation-IDE/actions/runs/52041381049/job/160910694321)
passed setup, offline verification, smoke, and all 67 backend tests including
the real demo. macOS aliases `/var` to `/private/var`; the project store now
resolves the project root once before checking for symlinks inside it.
The Windows job in the same matrix also passed.

Apple silicon remains unverified: neither the
[macos-latest job](https://github.com/Immense-Thapathali/AI-presentation-IDE/actions/runs/52041381049/job/160910694074)
nor the [macOS 15 fallback](https://github.com/Immense-Thapathali/AI-presentation-IDE/actions/runs/52042437012)
had been assigned a runner at the time of writing. Use the dispatch input
`macos_15_arm_only=true` to try the alternate Apple silicon image without
canceling an active full matrix.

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
requires a ready managed toolchain. It compiles the TikZ illustration and
the Matplotlib figure, then renders the checked-in Manim scene and creates a
poster. This test skips when tools are unavailable unless
`SLIDEFORGE_REQUIRE_TOOLCHAIN=1` is set.

The integration test passed on Windows x64: it built the demo's TikZ figure PDF,
Matplotlib figure PNG, Manim MP4, and video poster. The same `npm run check`
reported 43 passing backend tests, 11 passing frontend tests, and three
symlink-related skips. The real builder remains opt-in and does not sandbox
Python source at the OS level.

## Latest managed validation

On 2026-12-28, managed run
[52215784210](https://github.com/Immense-Thapathali/KernovaSlides/actions/runs/52215784210)
passed on Ubuntu x64 (job 161469949485) and Windows x64 (job 161469949199).
Both jobs installed the pinned toolchain, passed the offline check and smoke
tests, and ran backend checks with `SLIDEFORGE_REQUIRE_TOOLCHAIN=1`. The checks
included real Beamer and Typst builds, PDF previews and exports, source
diagnostic mapping, and the managed PDF/Manim/FFmpeg output pipeline. Backend
results were 123 passed, 0 failed on Ubuntu and 120 passed, 0 failed on Windows;
remaining skips were platform-specific tests. The macOS jobs were still queued
and are not claimed as verified.

Standard CI run
[52215781620](https://github.com/Immense-Thapathali/KernovaSlides/actions/runs/52215781620)
also passed on commit `5123d78`, including Windows Node 22 workspace checks and
Linux Node 22 and Node 24 backend checks.
