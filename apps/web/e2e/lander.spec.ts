import { expect, test } from '@playwright/test'

// The lander (index.html, src/boot.ts): a first visit to / reads it, its button starts the app
// on the pad, and from then on / is the app. The other tests are a device that has started
// (playwright.config.ts); this one is a device that has nothing.
test.use({ storageState: { cookies: [], origins: [] } })

test('a first visit reads the lander, its button starts the app, and the next visit is the app', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))

  await page.goto('/')
  const start = page.getByRole('link', { name: 'Start typing, no account needed' }).first()
  await expect(start).toBeVisible()
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Give it an hour')
  // Reading it leaves nothing on the device, and the app is not there under it.
  expect(await page.evaluate(() => localStorage.length)).toBe(0)
  await expect(page.locator('.pad')).toHaveCount(0)
  // The Mac app's download is beside it: the latest release's zip, whatever its version.
  const mac = page.getByRole('link', { name: 'Download for Mac' }).first()
  await expect(mac).toBeVisible()
  await expect(mac).toHaveAttribute('href', 'https://github.com/kevinmarceloph/hissy-pad/releases/latest/download/HissyPad.zip')
  // Nothing wider than the window.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)

  await start.click()
  await expect(page.locator('.pad .row').first()).toBeVisible()
  await expect(page.locator('#lander')).toHaveCount(0)
  expect(new URL(page.url()).pathname).toBe('/pad/inbox')

  // The next visit to / is the app.
  await page.goto('/')
  await expect(page.locator('#lander')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Hours', exact: true })).toBeVisible()

  // /welcome is the lander for everyone.
  await page.goto('/welcome')
  await expect(page.getByRole('link', { name: 'Start typing, no account needed' }).first()).toBeVisible()
  expect(errors).toEqual([])
})

test('an address with a mode in it is the app, even on a first visit', async ({ page }) => {
  await page.goto('/#pad')
  await expect(page.locator('.pad .row').first()).toBeVisible()
  await expect(page.locator('#lander')).toHaveCount(0)
})
