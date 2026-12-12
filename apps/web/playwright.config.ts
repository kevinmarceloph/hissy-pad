import { defineConfig, devices } from '@playwright/test'

// Runs the dev server on its own port so it never collides with a running `pnpm dev`.
export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  // A first visit to / is the lander (index.html): the tests are a device that has started.
  use: {
    baseURL: 'http://localhost:5181',
    trace: 'retain-on-failure',
    storageState: { cookies: [], origins: [{ origin: 'http://localhost:5181', localStorage: [{ name: 'hissypad.started', value: '1' }] }] },
  },
  webServer: {
    command: 'pnpm exec vite --port 5181 --strictPort',
    url: 'http://localhost:5181',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'phone', use: { ...devices['Pixel 7'] } },
  ],
})
