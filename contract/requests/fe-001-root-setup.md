# FE-001: Root SlideForge setup

The frontend is now implemented inside the permitted `frontend/` zone, but the
repository still has the legacy root app and lacks the root setup required by
Part D of the SlideForge Build Pack.

## Requested root-owned changes

1. Commit Part A of the Build Pack as `/AGENTS.md`.
2. Convert the root package to npm workspaces for `frontend` and the future
   `backend` package.
3. Replace the legacy root dev/check/test scripts with the SlideForge workspace
   scripts (`dev`, `dev:fe`, `dev:be`, `check`, `test`).
4. Keep `main` and the existing root app untouched until the root owner has
   explicitly migrated it.

## Why

The frontend cannot lawfully make these changes because Part A reserves root
package/config files and `/AGENTS.md` for the user. Until the request is
applied, developers must run `npm install` and `npm run dev` inside
`frontend/`; root commands still target the legacy app.

## Status

Open; root owner action required.
