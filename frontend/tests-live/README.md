# F6 live acceptance (B3)

Start the B3 backend in mock-builder mode on `127.0.0.1:4317` with a fresh, disposable copy of its seven-slide `demo-lecture` fixture. The test edits the copy's Faraday source, simulates external edits and deletion, then leaves the resulting source/build outputs in place. Set `VITE_DEMO_PROJECT_PATH` to the same disposable copy for the live UI; omitting it can make the test target the checked-in fixture.

From `frontend/`, with Playwright Chromium installed:

```sh
VITE_DEMO_PROJECT_PATH=/path/to/disposable/demo-lecture \
  SLIDEFORGE_LIVE_DISPOSABLE=1 npx playwright test -c playwright.live.config.ts
```

The config starts only Vite in live API mode on `127.0.0.1:4174`, using the standard backend proxy. The default Playwright config does not run this test. Optionally set `SLIDEFORGE_LIVE_SCREENSHOTS=1` to save passing evidence under the ignored `test-results/live/` directory. For a refreshed documentation gallery with automatic app startup and shutdown, run `npm run screenshots` from the repository root.

This workflow uses real HTTP and SSE with the B3 mock builder. It verifies clean-buffer refresh, dirty-buffer conflict resolution, hash-guarded saves, and recovery after external deletion. It does not assert real LaTeX/Manim rendering, video verification, final-quality rendering, or export.

The POS live test uses the same disposable project. It saves the active
directory as a native presentation, saves edits from two source tabs, and
reopens it through Recent projects without scheduling a build.
