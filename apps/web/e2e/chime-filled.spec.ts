import { expect, test } from '@playwright/test'

// No chime in an hour that already has contents (Kevin, 2026-12-11): the page asks the
// store when a chime is due. The clock is the test's, and a stand-in takes the
// notifications, so what rang can be counted.
test('an hour with a line in it does not chime', async ({ page }) => {
  await page.addInitScript(() => {
    const rang: string[] = []
    ;(window as unknown as { rang: string[] }).rang = rang
    class Note {
      static permission = 'granted'
      static requestPermission = async () => 'granted'
      onclick: (() => void) | null = null
      constructor(title: string) {
        rang.push(title)
      }
      close() {}
    }
    ;(window as unknown as { Notification: unknown }).Notification = Note
  })
  await page.clock.install({ time: new Date(2026, 11, 11, 14, 25) })
  const rang = () => page.evaluate(() => (window as unknown as { rang: string[] }).rang.length)

  await page.goto('/#pad')
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('region', { name: 'Settings' }).getByRole('button', { name: 'Day start and chimes' }).click()
  const dialog = page.getByRole('dialog', { name: 'Hours settings' })
  await dialog.getByRole('group', { name: 'Chime at' }).getByText(':30', { exact: true }).click()
  await expect(dialog.getByRole('heading', { name: 'Chimes at :30' })).toBeVisible()
  await expect(dialog.getByText('An hour that already has a line in it does not chime.')).toBeVisible()
  await dialog.getByRole('button', { name: 'Close' }).click()

  // 2:30pm: the hour is empty, so it chimes.
  await page.clock.runFor('06:00')
  expect(await rang()).toBe(1)

  // A line put in 3pm: 3:30pm stays quiet, and 4:30pm, an empty hour again, chimes.
  await page.getByRole('button', { name: 'Hours', exact: true }).click()
  await page.getByRole('button', { name: /^Next hour, / }).click()
  await page.getByRole('button', { name: 'Add a line to this hour' }).click()
  await page.keyboard.type('Write the proposal')
  await expect(page.locator('.hour-lines .row')).toHaveCount(1)
  await page.clock.runFor('01:00:00')
  expect(await rang()).toBe(1)
  await page.clock.runFor('01:00:00')
  expect(await rang()).toBe(2)
})
