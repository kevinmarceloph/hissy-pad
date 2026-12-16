import { expect, test } from '@playwright/test'

// No chime in an hour that already has contents (Kevin, 2026-12-11): the page asks the
// store when a chime is due. On the hour it lists the hour's items left to do instead
// (2026-12-13). The clock is the test's, and a stand-in takes the notifications, so what
// rang can be read.
test('an hour with a line in it does not chime, and lists its items on the hour', async ({ page }) => {
  await page.addInitScript(() => {
    const rang: string[] = []
    const said: string[] = []
    ;(window as unknown as { rang: string[] }).rang = rang
    ;(window as unknown as { said: string[] }).said = said
    class Note {
      static permission = 'granted'
      static requestPermission = async () => 'granted'
      onclick: (() => void) | null = null
      constructor(title: string, options?: { body?: string }) {
        rang.push(title)
        said.push(options?.body ?? '')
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
  await expect(dialog.getByText('on the hour it lists the ones left to do instead')).toBeVisible()
  await dialog.getByRole('button', { name: 'Close' }).click()

  // 2:30pm: the hour is empty, so it chimes.
  await page.clock.runFor('06:00')
  expect(await rang()).toBe(1)

  // A line put in 3pm: on the hour it is listed, 3:30pm stays quiet, and 4:30pm, an empty
  // hour again, chimes.
  const last = () => page.evaluate(() => {
    const w = window as unknown as { rang: string[]; said: string[] }
    return `${w.rang.at(-1)}\n${w.said.at(-1)}`
  })
  await page.getByRole('button', { name: 'Hours', exact: true }).click()
  await page.getByRole('button', { name: /^Next hour, / }).click()
  await page.getByRole('button', { name: 'Add a line to this hour' }).click()
  await page.keyboard.type('Write the proposal')
  await expect(page.locator('.hour-lines .row')).toHaveCount(1)
  await page.clock.runFor('30:00')
  expect(await rang()).toBe(2)
  expect(await last()).toBe('3pm: 1 item\n\u2022 Write the proposal')
  await page.clock.runFor('30:00')
  expect(await rang()).toBe(2)
  await page.clock.runFor('01:00:00')
  expect(await rang()).toBe(3)
  expect(await last()).toContain('Where is this hour going?')

  // Settings lists the chimes that rang, the newest first (Kevin, 2026-12-15). The latest
  // hour's is new; the ones before it were read by themselves when a later hour chimed.
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('region', { name: 'Settings' }).getByRole('button', { name: 'Day start and chimes' }).click()
  const rung = page.getByRole('dialog', { name: 'Hours settings' }).getByRole('list', { name: 'Chimes that rang' }).getByRole('listitem')
  await expect(rung).toHaveCount(3)
  await expect(rung.nth(0)).toContainText('Today 4:30pm')
  await expect(rung.nth(0)).toContainText('New')
  await expect(rung.nth(0)).toContainText('Where is this hour going?')
  await expect(rung.nth(1)).toContainText('Today 3:00pm')
  await expect(rung.nth(1)).toContainText('Write the proposal')
  await expect(rung.nth(1)).not.toContainText('New')
  await expect(rung.nth(2)).toContainText('Today 2:30pm')
  if (process.env.SHOT) {
    await rung.nth(0).scrollIntoViewIfNeeded()
    await page.screenshot({ path: `${process.env.SHOT}/web-${test.info().project.name === 'phone' ? 'phone-width' : 'desktop'}.png` })
  }
})
