import { defineConfig, devices } from '@playwright/test'

const port = Number(process.env.PLAYWRIGHT_PORT ?? 4173)
const origin = `http://127.0.0.1:${port}`

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  reporter: 'line',
  use: {
    baseURL: origin,
    trace: 'retain-on-failure',
    // Most specs drive the source editor and console, which a new user has
    // hidden. The shortcut specs cover that simple default.
    storageState: {
      cookies: [],
      origins: [
        {
          origin,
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
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: `npm run dev -- --host 127.0.0.1 --port ${port} --strictPort --bypass-lock`,
    url: origin,
    reuseExistingServer: true,
  },
})
