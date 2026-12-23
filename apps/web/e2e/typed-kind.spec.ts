import { expect, test } from '@playwright/test'

// A line's type typed in front of it, in a real browser: "# " a header, "- " a plain bullet,
// "[ ] " a checkbox and "[x] " a ticked one. The marker leaves the words and the caret stays
// where it was in them; the box ticks and unticks with one press, and the line being typed in
// keeps the caret while another line's box is pressed.
test('typed markers set a line\'s type, and a checkbox ticks with one press', async ({ page }) => {
  await page.goto('/#pad')
  const row = (text: string) => page.locator('.row', { has: page.locator('.text', { hasText: new RegExp(`^${text}$`) }) })
  const typing = page.locator('.row.is-editing')

  await row('Eggs').locator('.text').click()
  await page.keyboard.press('Home')
  await page.keyboard.type('# ')
  await expect(typing).toHaveClass(/is-header/)
  await expect(typing.locator('textarea')).toHaveValue('Eggs')
  // The caret is still in front of the words.
  await page.keyboard.type('Two ')
  await expect(typing.locator('textarea')).toHaveValue('Two Eggs')
  await page.keyboard.press('Home')
  await page.keyboard.type('- ')
  await expect(typing).not.toHaveClass(/is-header/)
  await expect(typing.locator('textarea')).toHaveValue('Two Eggs')

  await page.keyboard.press('Home')
  await page.keyboard.type('[ ] ')
  await expect(typing).toHaveClass(/is-checkbox/)
  await expect(typing.locator('textarea')).toHaveValue('Two Eggs')
  // As tall as the lines beside it, the box before the words.
  expect(Math.abs((await typing.boundingBox())!.height - (await row('Oat milk').boundingBox())!.height)).toBeLessThan(0.6)

  // Enter starts another checkbox; "[x] " on a new line is a ticked one.
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await expect(typing).toHaveClass(/is-checkbox/)
  await page.keyboard.type('Butter')
  await page.keyboard.press('Enter')
  await page.keyboard.type('[x] Jam')
  await expect(typing).toHaveClass(/is-checkbox/)
  await expect(typing).toHaveClass(/is-done/)

  // One press ticks another line's box, and the caret stays in the line being typed in.
  const box = row('Butter').getByRole('checkbox')
  await expect(box).toHaveAttribute('aria-checked', 'false')
  await box.click()
  await expect(row('Butter')).toHaveClass(/is-done/)
  await expect(box).toHaveAttribute('aria-checked', 'true')
  await expect(typing.locator('textarea')).toBeFocused()
  await box.click()
  await expect(row('Butter')).not.toHaveClass(/is-done/)
})
