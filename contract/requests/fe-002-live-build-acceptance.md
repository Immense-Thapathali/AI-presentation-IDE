# FE-002: Unblock live build acceptance

The frontend can load the six-slide demo, read its file tree, and save source through B2 (`f2ae1a4`) with `SLIDEFORGE_BUILDER=mock`. `GET /api/jobs` and `POST /api/builds` return `501 FEATURE_NOT_IMPLEMENTED` on that server. This is a runtime milestone dependency, not a change to the agreed request shapes.

F6 still needs the B3+ server in mock-builder mode to produce a labelled PDF and video, expose job and diagnostics events, and serve the built files through `/artifacts`. Full F5/F6 live acceptance also needs the video verification, final render, and export endpoints. Please include a revision and launch command when these are ready so the frontend can verify the complete workflow.
