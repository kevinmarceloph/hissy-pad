import { expect, test, type Page } from '@playwright/test'

// Search says when a line it found is for: the chip its row has for the day, the night or the
// hour it is given to, and the recurring mark. In a real browser: lines of the Inbox are
// given to today, to tonight and made recurring from the toolbar's Hour… picker, and Search
// lists each with its chip; a line with none has none.

async function pick(page: Page, text: string, act: (picker: ReturnType<Page['getByRole']>) => Promise<void>) {
  const row = page.locator('.pad .row').filter({ hasText: text })
  await row.locator('.text').click()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Space')
  await page.getByRole('button', { name: 'Put in an hour', exact: true }).click()
  const picker = page.getByRole('dialog', { name: 'Pick an hour' })
  await act(picker)
  await expect(picker).toBeHidden()
  await page.keyboard.press('Escape')
}

test('Search marks the lines given to a day, a night or an hour, and the recurring ones', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })

  await page.goto('/#pad')
  await page.getByRole('button', { name: 'Select line' }).first().click()
  await page.keyboard.press('Control+a')
  await page.keyboard.press('Delete')
  await page.keyboard.press('Enter')
  for (const line of ['errand: pay the rent', 'errand: water the plants', 'errand: weekly review', 'errand: nothing planned']) {
    await page.keyboard.type(line)
    await page.keyboard.press('Enter')
  }
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')

  await pick(page, 'pay the rent', (p) => p.getByRole('button', { name: 'Today, no hour' }).click())
  await pick(page, 'water the plants', (p) => p.getByRole('button', { name: 'Tonight', exact: true }).click())
  await pick(page, 'weekly review', async (p) => {
    await p.getByRole('tab', { name: 'Repeat: Does not repeat' }).click()
    await p.getByRole('button', { name: 'Repeat: every week' }).click()
    await p.getByRole('button', { name: 'Done', exact: true }).click()
  })

  await page.getByRole('button', { name: 'Search', exact: true }).click()
  const search = page.getByRole('dialog', { name: 'Search' })
  await search.getByRole('combobox').fill('errand')
  const hit = (text: string) => search.getByRole('option').filter({ hasText: text })
  await expect(hit('pay the rent').locator('.slot')).toHaveText(', for TodayToday')
  await expect(hit('water the plants').locator('.slot')).toHaveText(', for TonightTonight')
  await expect(hit('nothing planned').locator('.slot')).toHaveCount(0)
  // The recurring item is found twice: its template, which says its rule, and the instance.
  await expect(hit('weekly review').locator('.slot.repeat')).toHaveCount(2)
  await expect(hit('weekly review').locator('.slot.repeat').filter({ hasText: 'Every week' })).toHaveCount(1)
  expect(errors).toEqual([])
})
