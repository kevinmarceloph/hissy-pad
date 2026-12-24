import { expect, test } from '@playwright/test'

const SHOTS = process.env.DIVIDER_SHOTS // a directory: save screenshots of each step

// A section divider in a real browser. The type is deprecated (2026-12-25): the type
// switcher no longer offers it, but a line that is one is still drawn as one, its words in
// the middle of the rule, and the line right under it cannot be indented (button off, Tab
// does nothing). A pasted "--- Words ---" is the way left to have one here.
test('a section divider is still drawn, centered, with no indent below it, and the toolbar offers none', async ({ page }, info) => {
  await page.goto('/#pad')
  const row = (text: string) => page.locator('.row', { has: page.locator('.text', { hasText: new RegExp(`^${text}$`) }) })
  const level = (text: string) => row(text).getAttribute('aria-level')

  await row('Oat milk').getByRole('button', { name: 'Select line' }).click()
  await expect(page.getByRole('button', { name: 'Header', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Divider', exact: true })).toHaveCount(0)
  await page.evaluate(() => {
    const data = new DataTransfer()
    data.setData('text/plain', '--- Aisle ---')
    window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  await expect(row('Aisle')).toHaveClass(/is-divider/)
  expect(await level('Aisle')).toBe('2')

  // The words are in the middle of the line's text column, a rule on each side.
  const text = (await row('Aisle').locator('.text').boundingBox())!
  const label = (await row('Aisle').locator('.divider-label').boundingBox())!
  expect(Math.abs(label.x + label.width / 2 - (text.x + text.width / 2))).toBeLessThan(2)
  expect(label.x - text.x).toBeGreaterThan(16)
  // One line tall, like the rows beside it.
  expect(Math.abs((await row('Aisle').boundingBox())!.height - (await row('Eggs').boundingBox())!.height)).toBeLessThan(0.6)
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/1-divider-${info.project.name}.png` })

  // The line right under it: Indent is off, and Tab leaves it where it is.
  await page.keyboard.press('Escape')
  await row('Eggs').getByRole('button', { name: 'Select line' }).click()
  await expect(page.getByRole('button', { name: 'Indent', exact: true })).toBeDisabled()
  await page.keyboard.press('Tab')
  expect(await level('Eggs')).toBe('2')
  // The one after that still goes under the line above it.
  await row('Eggs').getByRole('button', { name: 'Deselect line' }).click()
  await row('Kitchen towels').getByRole('button', { name: 'Select line' }).click()
  await expect(page.getByRole('button', { name: 'Indent', exact: true })).toBeEnabled()

  // A divider that is selected can be made another type: the switcher takes it out of the type.
  await row('Kitchen towels').getByRole('button', { name: 'Deselect line' }).click()
  await row('Aisle').getByRole('button', { name: 'Select line' }).click()
  await page.getByRole('button', { name: 'Bullet', exact: true }).click()
  await expect(row('Aisle')).not.toHaveClass(/is-divider/)
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/2-plain-${info.project.name}.png` })
})
