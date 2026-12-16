import { defineConfig, devices } from '@playwright/test'

// Runs the dev server on its own port so it never collides with a running `pnpm dev`.
// Every test starts from the welcome as plain lines of the Inbox (state/sample.ts,
// `setSamplePlain`): nothing in Today, in an hour or in Later, and no pad, so each test
// builds what it needs (`hissypad.sample` below). e2e/first-run.spec.ts takes it off and sees
// what a new user does.
export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  // A first visit to / is the lander (index.html): the tests are a device that has started.
  use: {
    baseURL: 'http://localhost:5181',
    trace: 'retain-on-failure',
    storageState: { cookies: [], origins: [{ origin: 'http://localhost:5181', localStorage: [{ name: 'hissypad.started', value: '1' }, { name: 'hissypad.sample', value: 'plain' }] }] },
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
