# Copilot Guide — Present Studio

**Role:** Backend, project infrastructure, MCP, validation, and rendering/QA foundations.
**Repository:** Mrimmesh/AI-presentation-IDE
**Read first:** PROGRESS.md, GEMINI.md, and this file.

## Product direction

Present Studio is an AI-native presentation development environment, not a one-click slide generator. External coding agents use their own native file-editing tools; Present Studio supplies the project model, live preview, presentation-aware inspection, rendering, validation, and playback. Keep it model-independent.

## Verified repository baseline

The inspected main branch contains:
- React 18 + TypeScript + Vite UI in src/.
- A Vite plugin in vite.config.ts exposing /api/project, /api/assets, and SSE at /api/events.
- Project data in project/project.json, deck.json, theme.json, symbols.json, and five slides/*/slide.json files.
- A read-only stdio MCP server in engine/mcp-server.mjs with five tools: inspect_deck, inspect_slide, get_theme_tokens, get_symbols_dag, and validate_deck.
- A CLI validator in engine/validate-project.mjs.

The existing UI is a basic editor, not a complete IDE. The MCP server is deliberately read-only today. Do not describe unimplemented functionality as complete.

## Your exclusive ownership

You own:
- vite.config.ts
- engine/**
- project/** schemas and data contracts (do not redesign starter slide content without a reason)
- Backend/engine tests and documentation
- mcp.config.example.json

You must NOT edit:
- src/** (Gemini owns the UI)
- GEMINI.md
- Gemini's progress log

Do not change shared UI/backend contracts without documenting the change in PROGRESS.md and notifying Gemini. Avoid changing package.json or shared TypeScript types without first recording the intended contract and waiting for the UI agent to acknowledge it.

## Your workstream

### 1. Filesystem bridge reliability
Audit and improve the existing Vite bridge:
- Validate incoming project payloads before writing.
- Keep all paths confined to the project root.
- Use atomic writes and preserve stable slide IDs/directories where possible.
- Avoid silently losing unknown project metadata or stale slide content.
- Handle malformed JSON, file watcher errors, shutdown, and concurrent external edits.
- Ensure the SSE stream emits valid newline-newline event framing and useful change events.
- Do not silently overwrite an external edit made while an app save is pending.

### 2. Project validation
Extend npm run validate to check the project manifest, deck, theme, symbols, slide files, element IDs/types/geometry, and referenced assets. Distinguish errors from warnings. Invalid or missing project files must produce useful messages and a non-zero exit code.

### 3. MCP
Keep the MCP interface presentation-aware and strict. Read-only inspection is acceptable for the first milestone; do not add write tools unless there is a clear security, validation, and atomicity design. Never expose arbitrary filesystem access. Keep protocol output on stdout and diagnostics on stderr.

### 4. Rendering and QA foundations
Audit what is actually present before adding dependencies. Propose a modular path for browser slide rendering and Playwright visual QA. Implement a small tested milestone rather than claiming Manim, FFmpeg, Python, or 3D support before it exists.

## Required workflow

1. Read the current files and the latest Gemini progress log.
2. Work only inside your ownership area.
3. Before a shared contract change, document the proposed request/response shape in PROGRESS.md.
4. Implement one coherent milestone.
5. Run relevant tests, npm run validate, and npm run build when the environment permits.
6. Record exact files changed, commands run, pass/fail results, and limitations in progress/COPILOT.md.
7. Commit your work on a dedicated branch and open a PR; do not force-push or overwrite Gemini's branch.
8. After Gemini reports completion, inspect the integration, resolve contract mismatches in your own files, and record the handoff.

## Existing API contract (verify before changing)

- GET /api/project: returns the project object consumed by the React app.
- PUT /api/project: accepts a project object and persists project/theme/deck/slide JSON.
- GET /api/assets: lists image assets.
- POST /api/assets: stores an image payload.
- GET /api/assets/:filename: serves an asset.
- GET /api/events: intended SSE stream for external file changes.

If you change this contract, document the old and new shape, update the example/configuration, and notify Gemini before merging.

## Definition of done

The backend milestone is done only when the behavior is implemented, validated with repeatable tests, and accurately documented. A skipped test is not a passing test. Never claim a feature works solely because code was added.
