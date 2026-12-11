import { expect, test } from '@playwright/test'

// What a new user sees: the welcome as it really is (the other tests start from its plain
// lines, playwright.config.ts). A first visit to the bare address opens on the Inbox, the
// welcome's lines are already in Today, in the hour it is now and in Later, and Settings
// takes all of it away.
test.use({ storageState: { cookies: [], origins: [] } })

test('a first visit opens on the Inbox with the welcome, which is in Today, Hours and Later too, and Settings clears it', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))

  await page.goto('/')
  const texts = page.locator('.pad .row .text')
  await expect(texts.first()).toHaveText('Welcome to HissyPad')
  // The Inbox, not Hours and not the list of pads.
  await expect(page).toHaveURL(/#pads?$/)
  // Its timed lines are under the two sections at its bottom, folded.
  await expect(page.getByRole('button', { name: /Scheduled/ })).toBeVisible()
  await expect(texts.filter({ hasText: 'This line is given to today' })).toHaveCount(0)

  // Today has the day's line and the hour's; Hours opens on the hour's.
  await page.goto('/#today')
  await expect(page.locator('.row .text', { hasText: 'This line is given to today' })).toBeVisible()
  await expect(page.locator('.row .text', { hasText: 'This line is in the hour it is now' })).toBeVisible()
  await page.goto('/#hours')
  await expect(page.locator('.row .text', { hasText: 'This line is in the hour it is now' })).toBeVisible()

  // A second visit to the bare address is Hours, as for everyone.
  await page.goto('/')
  await expect(page).toHaveURL(/#hours$|\/$/)
  await expect(page.locator('.row .text', { hasText: 'This line is in the hour it is now' })).toBeVisible()

  // Settings > Clear the welcome: the row is there, takes every sample line, and goes.
  await page.goto('/#settings')
  await page.getByRole('button', { name: 'Clear the welcome' }).click()
  await expect(page.getByRole('button', { name: 'Clear the welcome' })).toHaveCount(0)
  await page.goto('/#today')
  await expect(page.locator('.row .text', { hasText: 'This line is given to today' })).toHaveCount(0)
  await page.goto('/#pad')
  await expect(page.locator('.pad .row')).toHaveCount(1)
  await expect(page.locator('.row .text', { hasText: 'Welcome to HissyPad' })).toHaveCount(0)

  // The shortcuts: from Settings.
  await page.goto('/#settings')
  await page.getByRole('button', { name: 'Keyboard shortcuts' }).click()
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible()
  expect(errors).toEqual([])
})
