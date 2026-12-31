# Guide for coding agents

Read these before changing anything:

1. [docs/LIMITATIONS.md](./docs/LIMITATIONS.md): what does not work, what is
   unverified, test environment traps, and what to do next.
2. [NEXT_TASKS.md](./NEXT_TASKS.md): working rules and finished tasks.
3. [contract/README.md](./contract/README.md): required before any API or project
   format change.

Rules that must not be broken:

- Never enable real builds automatically or bypass project trust.
- Never disable a Chromium or Electron sandbox to make a test pass.
- Never call a platform or feature verified without a run that shows it.

`npm run check` runs the backend and frontend checks. Keep `docs/LIMITATIONS.md`
current: remove what you fix and add what you find.
