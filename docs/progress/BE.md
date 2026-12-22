# Backend progress

## Current milestone

**B0 — Materialize the SlideForge API and project contract**

### Completed

- Added OpenAPI 3.1 definitions for the REST endpoints, SSE stream, and generated artifact serving.
- Added JSON Schemas for the version 1 project manifest and text/video slide metadata.
- Added example project, slide, health, job, and error payloads.
- Documented project-root path safety, source/output separation, and mock-builder disclosure.

### Verification

- OpenAPI YAML parsed with Ruby Psych; all 76 local references resolved.
- All contract JSON schemas and examples parsed successfully.
- `node --test engine/*.test.mjs` — 5 passed.
- `npm run validate` — passed for the existing five-slide project.
- `npm run build` — passed after restoring dependencies in this worktree.
- `npm test` is unavailable on the current `main` baseline because no `test` script is defined; the existing Node test files were run directly.
- A JSON Schema/OpenAPI semantic validator is not installed, so schema conformance beyond parsing and reference resolution remains unverified.
- No runtime API or builder behavior is claimed by this contract-only milestone.

### Next

- Open and review the B0 contract PR before implementation milestones.
- Begin B1 core services only after B0 is reviewed and merged.

## Known risks for local debugging

- This repository still contains the previous Present Studio application; the SlideForge root workspace and backend server are not created by B0.
- Windows path handling, toolchain discovery, and all external rendering commands remain unimplemented and unverified.
- OpenAPI path parameters for nested artifact paths require backend traversal and symlink checks; URL encoding alone is not a security boundary.
