# Backend progress

## Current milestone

**B1 — Core project services, path safety, and demo fixture**

### Completed

- B0 contract was merged to `main` as PR #4, merge commit `44c256b`.
- Added strict TypeScript models and parsers for version 1 manifests and text/video slide metadata.
- Added project open/create/read/save services and slide create, duplicate, patch, delete, and reorder operations.
- Added project-relative path validation and an atomic Node filesystem store that rejects symlink paths and confines slide deletion.
- Added Beamer wrapper generation and stable SHA-256 input hashing.
- Added the six-slide Electromagnetic Induction fixture with Beamer, TikZ, matplotlib, and Manim sources.
- Added backend tests for project operations and rollback behavior, source preservation, path traversal/symlinks, hashing, wrapper generation, and fixture integrity.

### Verification

- `npm --prefix backend run check` — TypeScript build and 21 tests passed.
- `node --test engine/*.test.mjs` — 5 existing tests passed.
- `npm run validate` — existing Present Studio starter project passed.
- `npm run build` — existing frontend production build passed.
- OpenAPI YAML parsed and all 76 local references resolved; all contract JSON parsed.
- Python fixture syntax parsed; Python modules were not imported or executed. `pdflatex`, Manim, and FFmpeg are unavailable, so those sources remain uncompiled/unrendered.
- No renderer or REST server is implemented in B1.
- Windows behavior is not verified in this Linux environment.

### Next

- Add the backend API server, toolchain detection, and route tests in B2 after the root workspace is configured.

## Known risks for local debugging

- The root is still the Present Studio app; root workspaces, `/frontend`, root `AGENTS.md`, and the `dev`/`check` scripts are user-owned setup and are not yet present.
- The backend package currently relies on the root TypeScript install until it is wired into the agreed npm workspace.
- The Node filesystem adapter is a small JavaScript boundary module; core services are strict TypeScript. Adapter behavior is covered by runtime tests, but TypeScript cannot statically check its Node API usage in this baseline.
- The filesystem adapter rejects existing symlinks and checks canonical paths, but filesystem races from a concurrent local process are not eliminated by path-based Node APIs.
- Failed slide creation or duplication preserves incomplete files and reports their location rather than recursively deleting data another local process may have added.
- Windows path behavior, toolchain discovery, and all external rendering commands remain unimplemented or unverified.
- B1 creates no build outputs and does not claim that LaTeX, matplotlib, Manim, REST, MCP, or presentation playback works.
