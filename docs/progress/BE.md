# Backend progress

## Current milestone

**B2 — Backend HTTP API, health, SSE, artifacts, and serve CLI**

### Completed

- B0 contract was merged to `main` as PR #4, merge commit `44c256b`.
- B1 core services, path safety, wrapper generation, hashing, tests, and six-slide fixture are complete.
- Added a Fastify server with project open/create/read, file tree and validated file access, slide CRUD/reorder, diagnostics, and structured API errors.
- Added toolchain discovery through `where.exe`/`which` and `SLIDEFORGE_BUILDER` auto/real/mock selection.
- Added a named SSE event hub with disconnect cleanup and heartbeat handling.
- Added confined artifact reads, MIME types, and single byte-range support for MP4.
- Added `slideforge serve <projectPath>` and configurable `SLIDEFORGE_HOST`/`SLIDEFORGE_PORT`.
- Added OpenAPI response-schema validation to exercised JSON route tests, including the explicit 501 responses for future build/job/video/export milestones.
- Made the backend package self-contained with local TypeScript, Fastify, ESLint, and contract-test dependencies; `check` now runs typecheck, lint, build, and tests.
- Declared Node `>=20.19.0` for the supported ESLint 10 toolchain.
- Added strict TypeScript models and parsers for version 1 manifests and text/video slide metadata.
- Added project open/create/read/save services and slide create, duplicate, patch, delete, and reorder operations.
- Added project-relative path validation and an atomic Node filesystem store that rejects symlink paths and confines slide deletion.
- Added Beamer wrapper generation and stable SHA-256 input hashing.
- Added the six-slide Electromagnetic Induction fixture with Beamer, TikZ, matplotlib, and Manim sources.
- Added backend tests for project operations and rollback behavior, source preservation, path traversal/symlinks, hashing, wrapper generation, and fixture integrity.

### Verification

- `npm --prefix backend run check` — typecheck, lint, build, and 27 tests passed.
- `npm audit --prefix backend --audit-level=moderate` — no vulnerabilities found.
- CLI smoke test launched `node backend/.build/cli/main.js serve fixtures/demo-lecture`; `/api/project` returned the expected project and SIGTERM shut the server down cleanly.
- Live health probe found Python 3.12.3; LaTeX, Manim, and FFmpeg were missing, so builder mode reported `mock`.
- `node --test engine/*.test.mjs` — 5 existing tests passed.
- `npm run validate` — existing Present Studio starter project passed.
- Root `npm run build` — blocked because the root workspace dependencies are not installed (`tsc: not found`). Root setup is user-owned and was not changed.
- OpenAPI YAML parsed and all 76 local references resolved; all contract JSON parsed.
- Python fixture syntax parsed; Python modules were not imported or executed. `pdflatex`, Manim, and FFmpeg are unavailable, so those sources remain uncompiled/unrendered.
- Windows behavior is not verified in this Linux environment.

### Next

- Implement the B3 job queue, diagnostics store, and clearly watermarked mock builders. B2 routes for builds, jobs, video operations, and exports currently return structured 501 errors until their later milestones.

## Known risks for local debugging

- The root is still the Present Studio app; root workspaces, `/frontend`, root `AGENTS.md`, and the `dev`/`check` scripts are user-owned setup and are not yet present. The root frontend production build therefore remains unverified here.
- The Node filesystem adapter is a small JavaScript boundary module with a TypeScript declaration; adapter behavior is covered by runtime tests, but its implementation is not statically typechecked.
- The filesystem adapter rejects existing symlinks and checks canonical paths, but filesystem races from a concurrent local process are not eliminated by path-based Node APIs.
- Failed slide creation or duplication preserves incomplete files and reports their location rather than recursively deleting data another local process may have added.
- Build/job/video/export endpoints are explicit 501 responses; no builders, renderer, job queue, diagnostics store, file watcher, export pipeline, or MCP server are implemented yet.
- Toolchain detection and path handling have not been verified on Windows. The real LaTeX, matplotlib, Manim, and FFmpeg build paths remain unimplemented or unverified.
- ESLint currently covers the new server/CLI code and API tests; pre-existing lint findings in the older core modules were not changed as part of B2.
