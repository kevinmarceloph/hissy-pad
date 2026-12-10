import { expect, type Locator, type Page } from '@playwright/test'

// The page has two layouts: the sidebar at 900px and wider (DESK_MIN in src/app/deskSide.ts),
// where the pads are a list down the side, and the top bar under that, where they are tabs.
// These find the same things in either, so one test runs in both profiles.
export const isDesk = (page: Page): boolean => (page.viewportSize()?.width ?? 0) >= 900

// A pad's tab, or its item in the sidebar.
export const padTab = (page: Page, name: RegExp): Locator =>
  isDesk(page) ? page.getByRole('navigation', { name: 'Pads' }).getByRole('button', { name }) : page.getByRole('tab', { name })

// That pad is the one on screen.
export const expectPadOpen = (page: Page, name: RegExp) =>
  isDesk(page) ? expect(padTab(page, name)).toHaveAttribute('aria-current', 'page') : expect(padTab(page, name)).toHaveAttribute('aria-selected', 'true')

// The names of the pads, in order.
export const padNames = (page: Page): Locator => page.locator(isDesk(page) ? '.side-pads .side-row .name' : '[role=tab] .name')

// A mode's button (Hours, Today, Pads) is the one lit.
export const expectMode = (page: Page, name: string) =>
  expect(page.getByRole('button', { name, exact: true })).toHaveAttribute(isDesk(page) ? 'aria-current' : 'aria-pressed', isDesk(page) ? 'page' : 'true')

// To the Pads mode. The sidebar has no button for the mode itself (its Pads is the heading
// that folds the list): there a pad's item goes to it, and these tests' pad is the Inbox.
export const goPads = (page: Page) =>
  isDesk(page) ? padTab(page, /^Inbox/).click() : page.getByRole('button', { name: 'Pads', exact: true }).click()

// To Later: the Today screen's other tab (2026-12-10; one of the pads' tabs before).
export const goLater = async (page: Page) => {
  await page.getByRole('button', { name: 'Today', exact: true }).click()
  await page.getByRole('tab', { name: /^Later/ }).click()
  await openLaterDays(page)
}
// Later's days are folded until their headings are pressed (2026-12-10): open every one.
export const openLaterDays = async (page: Page) => {
  await page.locator('[role="tree"]').first().waitFor()
  const folded = page.locator('.section-head.is-group.is-folded button[aria-expanded="false"]')
  for (let n = await folded.count(); n > 0; n = await folded.count()) await folded.first().click()
}
