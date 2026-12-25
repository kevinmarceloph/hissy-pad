import { expect, test } from '@playwright/test'

// The section divider is retired (2026-12-25): the type switcher offers none, and a rule
// pasted as text ("--- Words ---") is an ordinary line that says just that, with no rule drawn.
test('no divider: the type switcher has none, and a pasted rule is an ordinary line', async ({ page }) => {
  await page.goto('/#pad')
  const row = (text: string) => page.locator('.row', { has: page.locator('.text', { hasText: new RegExp(`^${text}$`) }) })

  await row('Oat milk').getByRole('button', { name: 'Select line' }).click()
  await expect(page.getByRole('button', { name: 'Header', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Divider', exact: true })).toHaveCount(0)
  await page.evaluate(() => {
    const data = new DataTransfer()
    data.setData('text/plain', '--- Aisle ---')
    window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  await expect(row('--- Aisle ---')).toHaveCount(1)
  await expect(row('--- Aisle ---')).not.toHaveClass(/is-divider/)
  expect(await row('--- Aisle ---').getAttribute('aria-level')).toBe('2')

  // The line under it goes under it like under any line.
  await page.keyboard.press('Escape')
  await row('Eggs').getByRole('button', { name: 'Select line' }).click()
  await expect(page.getByRole('button', { name: 'Indent', exact: true })).toBeEnabled()
  await page.keyboard.press('Tab')
  expect(await row('Eggs').getAttribute('aria-level')).toBe('3')
})
