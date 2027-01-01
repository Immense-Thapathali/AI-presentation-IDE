import { defineConfig, devices } from '@playwright/test'

const port = 4174
const baseURL = `http://127.0.0.1:${port}`

export default defineConfig({
  testDir: './tests-live',
  outputDir: './test-results/live',
  workers: 1,
  retries: 0,
  timeout: 60_000,
  reporter: 'line',
  use: {
    baseURL,
    trace: 'retain-on-failure',
    // These specs drive the source editor and console, hidden by default.
    storageState: {
      cookies: [],
      origins: [
        {
          origin: baseURL,
          localStorage: [
            {
              name: 'slideforge.ui-settings.v1',
              value: JSON.stringify({ view: 'split', consoleOpen: true }),
            },
          ],
        },
      ],
    },
  },
  projects: [
    {
      name: 'chromium-live',
      use: { ...devices['Desktop Chrome'], channel: 'chromium' },
    },
  ],
  webServer: {
    command: `npm run dev -- --mode live --host 127.0.0.1 --port ${port} --strictPort --bypass-lock`,
    env: {
      VITE_API_MODE: 'live',
      VITE_API_BASE_URL: '',
      VITE_DEMO_PROJECT_PATH: process.env.VITE_DEMO_PROJECT_PATH,
    },
    url: baseURL,
    reuseExistingServer: false,
  },
})
