import { fileURLToPath } from 'node:url'
import { defineConfig } from '@playwright/test'

const repoRoot = fileURLToPath(new URL('../', import.meta.url))

export default defineConfig({
  testDir: './tests-screenshots',
  outputDir: './test-results/screenshots',
  workers: 1,
  retries: 0,
  timeout: 180_000,
  expect: { timeout: 15_000 },
  reporter: 'line',
  use: {
    baseURL: 'http://127.0.0.1:5173',
    browserName: 'chromium',
    viewport: { width: 1600, height: 900 },
    deviceScaleFactor: 1,
    colorScheme: 'light',
    reducedMotion: 'reduce',
    locale: 'en-US',
    timezoneId: 'UTC',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'node scripts/dev.mjs all',
    cwd: repoRoot,
    url: 'http://127.0.0.1:5173',
    reuseExistingServer: false,
    timeout: 120_000,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 15_000 },
    env: {
      SLIDEFORGE_BUILDER: 'mock',
      SLIDEFORGE_AI_PROVIDER: 'fake',
      VITE_API_BASE_URL: '',
      VITE_API_PROXY_TARGET: 'http://127.0.0.1:4317',
      VITE_DEMO_PROJECT_PATH: '',
      VITE_DEMO_MAXWELL_PROJECT_PATH: '',
    },
  },
})
