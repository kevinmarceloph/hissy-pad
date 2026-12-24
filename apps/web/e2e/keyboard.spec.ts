import { expect, test, type Page } from '@playwright/test'

// The app by keyboard alone (the plan: "Full keyboard navigation", 2026-12-24). After the
// page has loaded and a first line is clicked into, no test here touches the mouse. The rule
// each one holds the app to: the keyboard always has somewhere to act, a caret in a line or
// a line selected, and never falls to the empty page.

// Whether the keyboard has a place: a line being typed in, or lines selected.
const placed = (page: Page) => page.evaluate(() => {
  const el = document.activeElement
  return (el instanceof HTMLTextAreaElement && !!el.closest('.row')) || document.querySelectorAll('.pad .row.is-selected').length > 0
})

test('Esc from Search gives the caret back where it was', async ({ page }) => {
  await page.goto('/#pad')
  await page.locator('.pad .row .text').first().click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('one two')
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowLeft')
  // Cmd+K from a line being typed in, then Esc: the caret is where it was, so what is typed
  // next lands there.
  await page.keyboard.press('ControlOrMeta+k')
  const search = page.getByRole('dialog', { name: 'Search' })
  await expect(search).toBeVisible()
  await page.keyboard.type('two')
  await page.keyboard.press('Escape')
  await expect(search).toBeHidden()
  expect(await placed(page)).toBe(true)
  await page.keyboard.type('and ')
  await expect(page.locator('.pad .row textarea.text')).toHaveValue('one and two')

  // A line gone to from Search is selected, and the caret is not put back in the old one.
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('somewhere else')
  await page.keyboard.press('ControlOrMeta+k')
  await page.keyboard.type('one and')
  await page.keyboard.press('Enter')
  await expect(search).toBeHidden()
  await expect(page.locator('.pad .row.is-selected')).toHaveText(/one and two/)
  await expect(page.locator('.pad .row textarea.text')).toHaveCount(0)
})
