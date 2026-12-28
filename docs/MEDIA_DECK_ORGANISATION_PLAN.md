# Media and deck organisation plan

Implement this milestone as separate, reviewable pull requests on the existing
project model:

1. **Video import and playback:** extend the current `assets/` importer with
   bounded MP4/WebM validation, add imported-video metadata without changing
   legacy Manim slides, serve media with byte ranges, and reuse the presenter,
   navigator and PDF placeholder paths. Add drag-and-drop to create a video
   slide after the drop target.
2. **Deck sections:** add optional section metadata to the version-1 manifest,
   preserve old manifests as unsectioned decks, then implement section CRUD,
   reordering and slide movement in the existing navigator and APIs.
3. **Autoplay:** persist presentation-level and per-video preferences; use one
   active video element and explicit user controls, keeping audio unchanged
   when autoplay is blocked.
4. **Media refinements:** assess the shared asset panel, unused-asset report,
   poster controls and playback ranges after the core workflows are stable.

## Reuse and compatibility

The project already has a guarded atomic asset store, Manim video slides,
byte-range serving for generated MP4s, a shared presenter video frame, and PDF
placeholder pages. Imported videos should use those paths rather than introduce
a second renderer or slide collection. Existing version-1 manifests and
Manim-shaped `slide.json` files remain valid; new metadata is optional and old
slides default to their current Manim behavior. Both Beamer and Typst use the
same project-level video model.

## Migration and validation risks

- Video size limits must be large enough for useful clips but bounded in both
  the HTTP parser and importer; extension, MIME and container signature must
  agree.
- Sanitized-name collisions must remain errors, never overwrites; project path
  guards and `.pos` packaging must keep imported media inside the project.
- Imported slides must bypass Manim execution while retaining poster-based PDF
  export. Legacy Manim verification/render requirements must not change.
- Browser codec support varies. MP4/WebM playback, poster extraction, range
  requests, browser autoplay policy, and cold `.pos` reopen need explicit
  coverage before claiming support.
- Section persistence and slide ordering affect builds, exports, presenter
  navigation, MCP and project compatibility; this is a later contract change.
- Autoplay and section work are intentionally outside the first video-import PR.

## Phase 1 verification

Video import is implemented on `feat/video-assets-playback`. Linux backend
checks passed 121 tests (8 managed-toolchain skips), and the frontend passed
63 unit tests plus 32 Chromium tests. The focused browser tests cover dropping
video into both the navigator and source editor. The server integration test
covers validation, range streaming, `.pos` save/reopen, restored ready status,
and PDF placeholder export. Windows, macOS, physical desktop packaging and real
managed Typst/Manim runs remain unverified in this local phase.

## Phase 2 verification

Sections are implemented on `feat/deck-sections`, targeting the phase-1 PR.
The manifest keeps `slides` as the authoritative flattened order while optional
section metadata stores membership and collapse state. Backend coverage uses a
Typst project to move a Manim slide, persist `.pos`, and reject deletion of a
non-empty section. Browser coverage runs section creation, collapse, rename,
section reorder and cross-section slide moves for both Beamer and Typst.

## Phase 3 verification

Autoplay is implemented on `feat/video-autoplay`, targeting the section PR.
The global preference and video override/volume live in version-1 project
metadata, with old decks defaulting to no autoplay and volume 1. One native
video component handles imported and Manim media; navigation pauses the old
element before activating the new one. Tests cover playback, leave-slide pause,
disabled autoplay, blocked-browser fallback, persisted settings and `.pos`
round-trip. Audio is never muted as an autoplay workaround.

Hosted verification of the stack top succeeded for standard CI (Ubuntu/Windows
workspace, Node 22/24, contracts and security checks) and managed Ubuntu and
Windows real-output smoke runs. macOS jobs remained queued and are not claimed
as verified.
