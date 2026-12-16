import { expect, type Locator, type Page } from '@playwright/test'

// The page has two layouts: the sidebar at 900px and wider (DESK_MIN in src/app/deskSide.ts),
// where the pads are a list down the side beside the pad, and the top bar under that, where
// the Pads mode is two screens: the same list as the whole page, then a pad with the way back
// in its first row (2026-12-10; a row of tabs until then). These find the same things in
// either, so one test runs in both profiles. The tests start on a pad (`/#pad`).
export const isDesk = (page: Page): boolean => (page.viewportSize()?.width ?? 0) >= 900

// To the list of pads. With the sidebar it is always there.
export const toList = async (page: Page) => {
  if (isDesk(page)) return
  const back = page.getByRole('button', { name: 'All pads' })
  const list = page.getByRole('navigation', { name: 'Pads' })
  // The app starts a moment after the page has loaded (src/boot.ts), so wait for one of the
  // two screens before asking which it is.
  await expect(back.or(list)).toBeVisible()
  if (await back.isVisible()) await back.click()
  await expect(list).toBeVisible()
}

// A pad's item in the list of pads.
export const padTab = (page: Page, name: RegExp): Locator => page.getByRole('navigation', { name: 'Pads' }).getByRole('button', { name })

// Open a pad from the list, wherever the page is in the Pads mode.
export const openPad = async (page: Page, name: RegExp) => {
  await toList(page)
  await padTab(page, name).click()
}

// The New pad dialog, from the list's last entry.
export const newPad = async (page: Page) => {
  await toList(page)
  await page.getByRole('button', { name: 'New pad' }).click()
}

// That pad is the one on screen.
export const expectPadOpen = (page: Page, name: RegExp) =>
  isDesk(page) ? expect(padTab(page, name)).toHaveAttribute('aria-current', 'page') : expect(page.locator('.pad-head > h2')).toHaveText(name)

// The names of the pads, in order. Where there is no sidebar the list has to be on screen (`toList`).
export const padNames = (page: Page): Locator => page.locator('.side-pads .side-row .name')

// A mode's button (Hours, Today, Pads) is the one lit.
export const expectMode = (page: Page, name: string) =>
  expect(page.getByRole('button', { name, exact: true })).toHaveAttribute(isDesk(page) ? 'aria-current' : 'aria-pressed', isDesk(page) ? 'page' : 'true')

// To the Pads mode, on a pad. The sidebar has no button for the mode itself (its Pads is the
// heading that folds the list): there a pad's item goes to it, and these tests' pad is the
// Inbox. With no sidebar the nav's Pads goes back to the screen the mode was on, which is a pad.
export const goPads = (page: Page) =>
  isDesk(page) ? padTab(page, /^Inbox/).click() : page.getByRole('button', { name: 'Pads', exact: true }).click()

// To Later's lines, the ones with a reminder: Remind (2026-12-11; Later for a day before),
// an item of the sidebar under Today, and with no sidebar a tab of the Today screen.
export const goLater = async (page: Page) => {
  if (isDesk(page)) await page.getByRole('button', { name: 'Remind', exact: true }).click()
  else {
    await page.getByRole('button', { name: 'Today', exact: true }).click()
    await page.getByRole('tab', { name: /^Remind/ }).click()
  }
  await openLaterDays(page)
}
// Remind is the screen that is up.
export const expectLater = (page: Page) =>
  isDesk(page) ? expectMode(page, 'Remind') : expect(page.getByRole('tab', { name: /^Remind/ })).toHaveAttribute('aria-selected', 'true')
// Today says how many of its lines wait for an hour (`n`: a number, or its pattern): beside
// its item in the sidebar, and on its tab where there is none.
export const expectWaiting = (page: Page, n: string) =>
  isDesk(page)
    ? expect(page.getByRole('button', { name: 'Today', exact: true })).toHaveAttribute('title', new RegExp(`^Today: ${n} to schedule$`))
    : expect(page.getByRole('tab', { name: new RegExp(`^Today, ${n} to schedule$`) })).toBeVisible()
// Later's days are folded until their headings are pressed (2026-12-10): open every one.
export const openLaterDays = async (page: Page) => {
  await page.locator('[role="tree"]').first().waitFor()
  const folded = page.locator('.section-head.is-group.is-folded button[aria-expanded="false"]')
  for (let n = await folded.count(); n > 0; n = await folded.count()) await folded.first().click()
}
