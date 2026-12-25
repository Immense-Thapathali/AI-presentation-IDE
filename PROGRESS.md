# Present Studio — Parallel Development Progress

This is the shared status board. Detailed logs are kept separately so the two agents do not overwrite each other's updates.

- Copilot guide: guide.md
- Gemini guide: GEMINI.md
- Copilot work log: progress/COPILOT.md
- Gemini work log: progress/GEMINI.md

## Working agreement

1. Copilot owns backend/engine files as defined in guide.md.
2. Gemini owns frontend files under src/ as defined in GEMINI.md.
3. Neither agent edits the other's owned files or guide.
4. Both agents may read the entire repository.
5. Each agent commits to its own branch and opens a PR. Do not force-push.
6. Before starting a new milestone, fetch the latest main branch and inspect the other agent's latest progress log.
7. Record completed work only after implementation and tests. Include commit/PR links, exact files, commands, results, and known limitations.
8. If a cross-boundary change is needed, write a request here first. The owner of the affected files implements it.
9. Once both milestones are available, compare the actual API/data contracts, integrate, run full validation/build, and update this board.
10. Do not claim the agents have communicated or merged until there is a recorded handoff/PR review.

## Baseline audit — 2026-12-21

### Present in the inspected main branch
- React 18 + TypeScript + Vite editor.
- Basic slide list, canvas, inspector, notes, add-slide, JSON export, and presentation navigation.
- Vite local project bridge with project, asset, and SSE endpoints.
- Five persisted slide JSON files plus project/theme/symbol manifests.
- Read-only MCP server with five inspection/validation tools.
- CLI project validator.

### Gaps verified during inspection
- Browser fallback data has three slides, while the persisted project contains five.
- The frontend does not subscribe to the SSE endpoint.
- MCP tools are read-only.
- UI editing and slide-management features are incomplete.
- The validator currently focuses primarily on deck/slide content; broader manifest/theme/symbol validation is still needed.
- No actual Manim/Matplotlib/FFmpeg rendering pipeline or Playwright visual QA was found in the inspected files.

### Parallel work allocation

| Workstream | Owner | Status |
|---|---|---|
| Filesystem bridge correctness, safe persistence | Copilot | In progress |
| Validator and engine tests | Copilot | Implemented; CI result pending |
| MCP inspection hardening and rendering/QA design | Copilot | Pending |
| React editor, slide interactions, editing tools | Gemini | Not started |
| SSE client, external-edit conflict UX | Gemini | Waiting for backend contract confirmation |
| UI tests and responsive/accessibility pass | Gemini | Not started |
| Integration and end-to-end verification | Both; Copilot coordinates | Pending |

## Shared contract requests

The toolchain health contract was updated in this worktree: REST `ToolStatus`
now includes `state` and `error`; generated frontend types and mocks match the
OpenAPI schema. No other-agent acknowledgment or merge is claimed; review this
change during integration. Propose other changes here with:
- Requesting agent
- Existing behavior
- Required behavior and exact request/response shape
- Reason and compatibility impact
- Acknowledgement from the owning agent

## Integration log

### Copilot milestone — 2026-12-21
- Expanded the project validator and added regression tests.
- Fixed SSE event framing in the Vite bridge.
- Added CI for tests, project validation, and production build.
- See [Copilot work log](./progress/COPILOT.md) for commit references and test status. CI result was not yet visible when recorded.

Gemini UI implementation has not yet been confirmed in the shared progress log. Update this section only after inspecting actual commits.

### Copilot — Windows managed toolchain
- Added a pinned Windows x64 per-user toolchain setup and health reporting.
- PDF, Manim, and FFmpeg smoke tests passed locally; REST health reported all
  managed tools ready while builder mode remained mock.
- Added explicit opt-in real builders for LaTeX slides/figures, Matplotlib,
  Manim, and video posters; the checked-in demo integration test passes.
- Connected the workspace's Build all action to the backend job API, with
  progress polling and refreshed slide statuses. A real-mode build of all six
  demo slides completed successfully.
- See [Copilot work log](./progress/COPILOT.md) for measured footprint,
  commands, CI, and remaining limits. macOS/Linux packaging is still pending.
