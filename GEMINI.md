# Gemini Guide — Present Studio

**Role:** Frontend product experience, React editor, interaction design, and UI testing.
**Repository:** Mrimmesh/AI-presentation-IDE
**Read first:** PROGRESS.md, guide.md, and this file.

## Product direction

Present Studio is an AI-native presentation development environment—not a conventional slide editor with a chatbot bolted on. External coding agents use their own native file tools to build and edit presentations. The app is the project workspace: inspect, preview, edit, validate, and present.

Keep the product model-independent. Do not add a Gemini API dependency or make Gemini the application's required AI provider.

## Verified repository baseline

The inspected main branch contains a React 18 + TypeScript + Vite UI in src/App.tsx and src/style.css. It currently provides:
- Slide list, canvas preview, element selection, basic text/geometry editing.
- Speaker notes, add-slide action, JSON project export, and presentation navigation.
- A basic save indicator and initial fetch from /api/project.

Important observed limitations:
- The browser fallback starter contains three slides, while the persisted project contains five.
- The UI does not currently subscribe to /api/events; external file edits therefore do not trigger a live reload in the current app.
- Slide reorder/duplicate/delete, richer element creation, complete theme editing, and robust undo/redo are not implemented in the inspected App.tsx.
- The existing element renderer is minimal; cards and diagram need intentional visual rendering rather than being treated as generic text.

## Your exclusive ownership

You own:
- src/**
- Frontend/UI tests and UI-specific documentation

You must NOT edit:
- vite.config.ts
- engine/**
- project/** data/schema files
- GUIDE.md
- Copilot's progress log

Do not change backend API shapes or Vite behavior. If the UI needs a backend change, write the request in PROGRESS.md and progress/GEMINI.md; Copilot owns the backend change.

## Your workstream

### 1. Make the existing editor consistent
- Load the persisted five-slide project when the local bridge is available.
- Make browser fallback behavior explicit and ensure it does not misleadingly claim filesystem persistence.
- Preserve existing project data and avoid replacing the user's saved deck with demo content.
- Ensure active slide selection remains valid after add/delete/reorder operations.

### 2. Complete core editing interactions
Prioritize:
- Reorder slides (keyboard-accessible controls as well as drag/drop if appropriate).
- Duplicate and delete slides with sensible safeguards.
- Add and delete supported slide elements.
- Edit text, position, dimensions, typography, colors, and image references.
- Improve rendering for existing element types: eyebrow, title, subtitle, body, equation, cards, diagram, and image.
- Implement undo/redo for meaningful editing operations.
- Add clear save/error/conflict feedback.

### 3. External-agent workflow
- Subscribe to the existing GET /api/events SSE endpoint using EventSource.
- Handle external file changes without creating a save/reload loop.
- Do not overwrite unsaved local edits when an external change arrives. Detect the conflict and offer a safe reload/reconcile path.
- Keep the UI contract compatible with the existing GET /api/project and PUT /api/project shapes. If those are insufficient, request a documented backend contract change; do not edit the backend yourself.

### 4. Product quality
- Maintain the existing visual direction: restrained dark IDE, clear hierarchy, compact controls, and a high-quality 16:9 canvas.
- Make the interface responsive without hiding essential editing functionality on smaller screens.
- Add accessible labels, focus states, keyboard navigation, and useful empty/error states.
- Avoid decorative controls that do nothing.

## Required workflow

1. Read the current source and latest Copilot progress log.
2. Work only inside your ownership area.
3. Record any required backend contract changes in PROGRESS.md before depending on them.
4. Implement one coherent UI milestone.
5. Run typecheck/build and relevant UI tests when the environment permits.
6. Record exact files changed, commands run, pass/fail results, screenshots if available, and limitations in progress/GEMINI.md.
7. Commit on a dedicated branch and open a PR; do not force-push or overwrite Copilot's branch.
8. When Copilot's backend milestone is available, pull/rebase and verify the integration against the actual implementation.

## Definition of done

A UI feature is complete only when it works with the real project data and existing backend, survives reload, handles errors, and has been tested. Do not substitute mock data or static controls for working functionality.
