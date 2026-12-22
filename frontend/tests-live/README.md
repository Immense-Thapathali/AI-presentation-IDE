# F6 live acceptance (B3)

Start the B3 backend (`36d2f48`) in mock-builder mode on `127.0.0.1:4317` with a fresh, disposable copy of its six-slide `demo-lecture` fixture. The test changes the copy's Faraday source and leaves the resulting build outputs in place. The Welcome demo path is relative to the backend's working directory (`../fixtures/demo-lecture` by default); set `VITE_DEMO_PROJECT_PATH` if the disposable copy is elsewhere.

From `frontend/`, with Playwright Chromium installed:

```sh
SLIDEFORGE_LIVE_DISPOSABLE=1 npx playwright test -c playwright.live.config.ts
```

The config starts only Vite in live API mode on `127.0.0.1:4174`, using the standard backend proxy. The default Playwright config does not run this test. Optionally set `SLIDEFORGE_LIVE_SCREENSHOTS=1` to save passing evidence under `docs/progress/screens/f6-live-*.png`.

This workflow uses real HTTP and SSE with the B3 mock builder. It does not assert real LaTeX/Manim rendering, video verification, final-quality rendering, or export.
