# SlideForge

SlideForge is a local-first, source-authored presentation IDE for STEM lectures.
It includes a React/Vite workspace, a local Node backend, a starter project, and
an MCP server for presentation-aware coding agents.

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

## Managed build toolchain

Windows x64 users can install a pinned, per-user Python/Manim/LaTeX toolchain
and run real output smoke tests:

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
- `npm run dev:be` — run only the local backend.
- `SLIDEFORGE_BUILDER=real` (or the PowerShell environment variable above) —
  explicitly opt into real builds; `auto` remains mock.
